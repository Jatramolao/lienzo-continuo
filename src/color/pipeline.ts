// Aplica un Look a una imagen: preset + intensidad (Worker) → Orton → Halación → grano.
// El mismo camino sirve a la vista previa (copia de 1.920 px) y a la exportación (original al
// tamaño de dibujo). Los radios de Orton y Halación son proporcionales al tamaño de la imagen,
// así que el resultado se ve igual a cualquier escala.
// ⛔ Sin ctx.filter (iOS): los desenfoques van por blur.ts.
import { LOOKS, type Look, type LookId } from "./looks.ts";
import type { ColorSettings } from "./settings.ts";
import { applyHalation, applyOrtonGlow } from "./optics.ts";
import { applyGrainPixels } from "./grain.ts";
import type { GradeRequest } from "./worker.ts";

export { LOOKS };
export type { Look, LookId };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (d: Uint8ClampedArray) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<{ id: number; buffer?: ArrayBuffer; error?: string }>) => {
    const job = pending.get(e.data.id);
    if (!job) return;
    pending.delete(e.data.id);
    if (e.data.buffer) job.resolve(new Uint8ClampedArray(e.data.buffer));
    else job.reject(new Error(e.data.error ?? "Falló el procesamiento de color"));
  };
  worker.onerror = (e) => {
    for (const job of pending.values()) job.reject(new Error(e.message || "Falló el procesamiento de color"));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function gradeInWorker(data: Uint8ClampedArray, width: number, height: number, look: Look, intensity: number): Promise<Uint8ClampedArray> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    const msg: GradeRequest = { id, buffer: data.buffer as ArrayBuffer, width, height, preset: look.preset, intensity };
    getWorker().postMessage(msg, [msg.buffer]);
  });
}

export function lookById(id: LookId): Look {
  return LOOKS.find((l) => l.id === id)!;
}

/**
 * Devuelve una imagen nueva con los ajustes de color aplicados, del tamaño de `source` o de `size`
 * si se indica. No cierra `source`: quien la pasó decide cuándo liberarla.
 */
export async function gradeImage(
  source: CanvasImageSource & { width: number; height: number },
  settings: ColorSettings,
  size?: { width: number; height: number },
): Promise<ImageBitmap> {
  const look = lookById(settings.lookId);
  const width = Math.max(1, Math.round(size?.width ?? source.width));
  const height = Math.max(1, Math.round(size?.height ?? source.height));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D no disponible");
  try {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, width, height);
    const graded = await gradeInWorker(ctx.getImageData(0, 0, width, height).data, width, height, look, settings.intensity);
    ctx.putImageData(new ImageData(graded as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
    applyOrtonGlow(ctx, canvas, settings.orton);
    applyHalation(ctx, canvas, settings.halation);
    if (settings.grain !== "none") {
      const img = ctx.getImageData(0, 0, width, height);
      applyGrainPixels(img.data, settings.grain);
      ctx.putImageData(img, 0, 0);
    }
    return await createImageBitmap(canvas);
  } finally {
    canvas.width = 0;
  }
}

/** Miniatura (data URL JPEG) de `source` con los ajustes aplicados, o sin color si son null. */
export async function lookThumbnail(
  source: CanvasImageSource & { width: number; height: number },
  settings: ColorSettings | null,
  maxSide = 240,
): Promise<string> {
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const size = { width: Math.max(1, Math.round(source.width * scale)), height: Math.max(1, Math.round(source.height * scale)) };
  const bitmap = settings ? await gradeImage(source, settings, size) : await createImageBitmap(source as ImageBitmapSource, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "high" });
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  try {
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    bitmap.close();
    canvas.width = 0;
  }
}
