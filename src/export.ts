import {
  canvasSize,
  drawCellInWindow,
  drawLayerInWindow,
  layerBounds,
  photoRectInCell,
  sliceWindows,
  type Cell,
  type Layer,
  type Photo,
  type PresetId,
  type Rect,
} from "./geometry.ts";
import { MAX_CANVAS_AREA, decodeOriginal } from "./images.ts";
import { captureTimes, withCaptureTime } from "./exif.ts";
import type { ColorSettings } from "./color/settings.ts";
import { CREDIT_FONT_LABEL, CREDIT_FONT_VALUE, drawCredits, hasCredits, type Credits } from "./credits.ts";

export interface ExportedSlide {
  blob: Blob;
  filename: string;
}

async function canvasToJpg(canvas: HTMLCanvasElement, taken: Date): Promise<Blob> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob devolvió null"))), "image/jpeg", 0.95),
  );
  const bytes = withCaptureTime(new Uint8Array(await blob.arrayBuffer()), taken);
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: blob.type });
}

export interface FilledCell {
  cell: Cell;
  photo: Photo;
}

/** Cuánto se multiplica la salida: 1 = 1080 px de ancho (Instagram), 2 = 2160 px (alta resolución). */
export type ExportFactor = 1 | 2;

export const HI_RES_NOTE = "Para portafolio, impresión o archivo. Instagram reduce las imágenes: ahí usa 1080 px.";

/** Tamaño final de cada diapositiva, en px. */
export function exportSize(preset: PresetId, factor: ExportFactor): { width: number; height: number } {
  const s = canvasSize(preset, 1);
  return { width: s.width * factor, height: s.height * factor };
}

export interface ExportInput {
  layers: Layer[];
  /** Celdas de plantilla con foto; las vacías no se incluyen. */
  cells: FilledCell[];
  cellRadius: number;
  preset: PresetId;
  slideCount: number;
  background: string;
  /** Ajustes de color para todas las fotos; null = sin color. */
  color: ColorSettings | null;
  /** Créditos para la última diapositiva; null o vacíos = sin créditos. */
  credits: Credits | null;
  factor: ExportFactor;
  /** Para dejar de preparar si la persona cierra la ventana o cambia el tamaño. */
  signal?: AbortSignal;
  /** Avance real, de 0 a 1. */
  onProgress?: (done: number) => void;
}

const intersectsX = (a: Rect, window: Rect) => a.x < window.x + window.width && a.x + a.width > window.x;

/**
 * A 1080 px las diapositivas se preparan todas juntas y cada original se decodifica una sola vez. En
 * alta resolución se preparan de una en una: ocupan cuatro veces más memoria y en un teléfono podrían
 * no caber juntas. A cambio, una foto que cruza un corte se decodifica una vez por diapositiva.
 */
export async function exportSlides(input: ExportInput): Promise<ExportedSlide[]> {
  const windows = sliceWindows(input.preset, input.slideCount);
  const times = captureTimes(windows.length);
  if (input.factor === 1) return exportWindows(input, windows, 0, times, input.onProgress);
  const out: ExportedSlide[] = [];
  for (const [i, win] of windows.entries()) {
    const part = input.onProgress && ((done: number) => input.onProgress!((i + done) / windows.length));
    out.push(...(await exportWindows(input, [win], i, [times[i]!], part)));
  }
  return out;
}

/**
 * Renderiza cada diapositiva de `windows` a su tamaño final: primero las celdas y luego las capas libres,
 * cada una desplazada a su ventana. Cada original se decodifica una sola vez, se dibuja en
 * las que toca y se libera: nunca hay dos originales decodificados a la vez, aunque una foto
 * panorámica cruce muchos cortes. `firstIndex` es la posición de la primera en el carrusel.
 */
async function exportWindows(input: ExportInput, windows: Rect[], firstIndex: number, times: Date[], onProgress?: (done: number) => void): Promise<ExportedSlide[]> {
  const { layers, cells, cellRadius, preset, slideCount, background, color, credits, factor } = input;
  // El motor de color se carga solo si hay un Look elegido.
  const engine = color ? await import("./color/pipeline.ts") : null;
  const { height } = canvasSize(preset, slideCount);

  const canvases = windows.map((win) => {
    const canvas = document.createElement("canvas");
    canvas.width = win.width * factor;
    canvas.height = height * factor;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D no disponible");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(factor, factor); // lo demás sigue dibujando en coordenadas de 1080 px
    return { canvas, ctx };
  });

  // Mismo orden que en pantalla: celdas primero y capas libres encima.
  // `size` es el tamaño en px del lienzo al que se dibuja la foto: se decodifica a ese tamaño.
  const items = [
    ...cells.map((c) => {
      const p = photoRectInCell(c.cell.bounds, c.photo);
      return {
        imageId: c.photo.imageId,
        bounds: c.cell.bounds,
        size: { width: p.width, height: p.height },
        draw: (ctx: CanvasRenderingContext2D, image: ImageBitmap, win: Rect) =>
          drawCellInWindow(ctx, c.cell, cellRadius, c.photo, image, win),
      };
    }),
    ...layers.map((layer) => ({
      imageId: layer.imageId,
      bounds: layerBounds(layer),
      size: { width: layer.naturalWidth * layer.scale, height: layer.naturalHeight * layer.scale },
      draw: (ctx: CanvasRenderingContext2D, image: ImageBitmap, win: Rect) => drawLayerInWindow(ctx, layer, image, win),
    })),
  ];

  // Cada foto cuenta como un paso y guardar cada diapositiva, como otro.
  const steps = items.filter((item) => windows.some((win) => intersectsX(item.bounds, win))).length + windows.length;
  let step = 0;
  const advance = () => onProgress?.(++step / steps);

  try {
    for (const item of items) {
      if (input.signal?.aborted) throw new DOMException("Exportación cancelada", "AbortError");
      const touched = windows.flatMap((win, i) => (intersectsX(item.bounds, win) ? [i] : []));
      if (!touched.length) continue;
      const { width, height: h } = item.size;
      // El techo nunca baja del tamaño que usa la salida de 1080: alta resolución no puede verse peor.
      const maxArea = factor === 1 ? Infinity : Math.max(MAX_CANVAS_AREA, width * h);
      let original = await decodeOriginal(item.imageId, { width: width * factor, height: h * factor }, maxArea);
      try {
        if (engine && color) {
          const graded = await engine.gradeImage(original, color);
          original.close();
          original = graded;
        }
        for (const i of touched) item.draw(canvases[i]!.ctx, original, windows[i]!);
      } finally {
        original.close();
      }
      advance();
    }

    if (credits && hasCredits(credits) && firstIndex + windows.length === slideCount) {
      // Las fuentes de la app se cargan bajo demanda: hay que pedirlas antes de dibujar texto.
      await Promise.all([document.fonts.load(`500 24px ${CREDIT_FONT_LABEL}`), document.fonts.load(`500 24px ${CREDIT_FONT_VALUE}`)]);
      const last = windows.length - 1;
      drawCredits(canvases[last]!.ctx, credits, windows[last]!.width, height, slideCount, windows[last]!.x, factor);
    }

    const out: ExportedSlide[] = [];
    for (const [i, { canvas }] of canvases.entries()) {
      out.push({
        blob: await canvasToJpg(canvas, times[i]!),
        filename: `gafu_${String(firstIndex + i + 1).padStart(2, "0")}${factor === 1 ? "" : `_${canvas.width}`}.jpg`,
      });
      canvas.width = 0; // libera la memoria de la diapositiva ya codificada
      advance();
    }
    return out;
  } finally {
    for (const { canvas } of canvases) canvas.width = 0;
  }
}

export async function downloadSlides(slides: ExportedSlide[]): Promise<void> {
  for (const [i, s] of slides.entries()) {
    const url = URL.createObjectURL(s.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = s.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Safari empieza a leer el archivo después del clic: liberarlo en el acto puede cortar la descarga.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    if (i < slides.length - 1) await new Promise((r) => setTimeout(r, 300));
  }
}

/**
 * iPhone/iPad: Safari manda las descargas a la app Archivos y ninguna página puede escribir en Fotos.
 * Ahí "Guardar" abre la hoja de compartir, que trae "Guardar imágenes" (van a Fotos).
 */
export function savesViaShare(): boolean {
  if (typeof navigator === "undefined") return false;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios && typeof navigator.canShare === "function";
}

/** Devuelve true si el navegador pudo abrir la hoja de compartir con los archivos. */
export async function shareSlides(slides: ExportedSlide[]): Promise<boolean> {
  const files = slides.map((s) => new File([s.blob], s.filename, { type: s.blob.type }));
  if (!navigator.canShare?.({ files })) return false;
  await navigator.share({ files });
  return true;
}
