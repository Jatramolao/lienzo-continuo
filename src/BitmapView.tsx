import { useEffect, useRef } from "react";

/** Dibuja un bitmap a su tamaño; el CSS decide cuánto ocupa en pantalla. */
export function BitmapView({ bitmap, className }: { bitmap: ImageBitmap | null; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !bitmap) return;
    if (c.width !== bitmap.width || c.height !== bitmap.height) {
      c.width = bitmap.width;
      c.height = bitmap.height;
    }
    const ctx = c.getContext("2d");
    // Un PNG con transparencia dejaría ver la foto anterior del mismo tamaño.
    ctx?.clearRect(0, 0, c.width, c.height);
    ctx?.drawImage(bitmap, 0, 0);
  });
  return <canvas ref={ref} className={className} />;
}
