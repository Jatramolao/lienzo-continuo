// El carrusel en chico, con las fotos de la persona: el mapa bajo el lienzo y las plantillas.
import { useEffect, useRef } from "react";
import { PRESETS, drawCellInWindow, drawLayerInWindow, tracePolygon, type Cell, type Layer, type Photo, type PresetId } from "../geometry.ts";
import { getImage } from "../images.ts";
import { BACKGROUND } from "../stageNodes.tsx";

/** Lado mayor de las copias con que se dibuja, en px. */
const SIDE = 128;
const copies = new WeakMap<ImageBitmap, HTMLCanvasElement>();

/** Copia diminuta de una foto: reducir 1.920 px en cada trazo es lento y se ve con dientes. */
function smallCopy(bitmap: ImageBitmap): HTMLCanvasElement | null {
  const done = copies.get(bitmap);
  if (done) return done;
  const k = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bitmap.width * k);
  c.height = Math.round(bitmap.height * k);
  const ctx = c.getContext("2d");
  if (!ctx || !c.width || !c.height) return null; // una foto ya liberada mide 0
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  copies.set(bitmap, c);
  return c;
}

const imageOf = (id: string, colored: boolean) => {
  const e = getImage(id);
  return e ? smallCopy((colored && e.graded?.bitmap) || e.preview) : null;
};

export interface ThumbContent {
  preset: PresetId;
  cells: Cell[];
  radius: number;
  photos: Record<number, Photo>;
  layers: Layer[];
  /** Hay un Look elegido: se dibujan las copias con color. */
  colored: boolean;
}

export function CarouselThumb({
  preset,
  cells,
  radius,
  photos,
  layers,
  colored,
  slideCount,
  width,
  className,
}: ThumbContent & {
  slideCount: number;
  /** Ancho en pantalla; el alto sale de la proporción. */
  width: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const p = PRESETS[preset];
  const full = { x: 0, y: 0, width: p.width * slideCount, height: p.height };
  const scale = width / full.width;
  const height = Math.round(full.height * scale);

  // Sin dependencias: las copias con color llegan sin que cambie ninguna propiedad. Dibujar todo
  // cuesta menos de un milisegundo y se junta en un solo trazo por cuadro.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const c = ref.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(width * dpr);
      c.height = Math.round(height * dpr);
      ctx.scale(c.width / full.width, c.height / full.height);
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, full.width, full.height);
      cells.forEach((cell, i) => {
        const photo = photos[i];
        const image = photo && imageOf(photo.imageId, colored);
        if (photo && image) return drawCellInWindow(ctx, cell, radius, photo, image, full);
        tracePolygon(ctx, cell.points, radius);
        ctx.fillStyle = "#8c8c8c";
        ctx.fill();
      });
      for (const layer of layers) {
        const image = imageOf(layer.imageId, colored);
        if (image) drawLayerInWindow(ctx, layer, image, full);
      }
    });
    return () => cancelAnimationFrame(frame);
  });
  return <canvas ref={ref} className={className} style={{ width, height }} aria-hidden="true" />;
}
