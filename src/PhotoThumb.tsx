// Miniatura de una foto del carrusel, con o sin el color elegido.
import { useEffect, useRef } from "react";
import { getImage } from "./images.ts";

/** Lado mayor de la miniatura, en px: la tira no debe retener copias de 1.920 px. */
const THUMB_SIDE = 200;

export function PhotoThumb({ imageId, colored, className, side = THUMB_SIDE }: { imageId: string; colored: boolean; className: string; side?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const e = getImage(imageId);
  const bitmap = e ? ((colored && e.graded?.bitmap) || e.preview) : null;
  useEffect(() => {
    const c = ref.current;
    if (!c || !bitmap) return;
    const s = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    c.width = Math.max(1, Math.round(bitmap.width * s));
    c.height = Math.max(1, Math.round(bitmap.height * s));
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  }, [bitmap, side]);
  return <canvas ref={ref} className={className} />;
}
