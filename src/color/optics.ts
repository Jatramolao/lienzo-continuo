// src/optics.ts — efectos ópticos post-grade, pre-grano: Orton, Tilt-Shift, Halación.
// Funciones puras sobre un canvas: no leen estado de la app (main.ts pasa los
// valores y el desenfoque cacheado del Tilt-Shift).
//
// ⚠️ No usar ctx.filter: iOS no lo soporta. Todo desenfoque pasa por blur.ts.

import { blurCanvas } from './blur.ts';

export function applyOrtonGlow(ctx: CanvasRenderingContext2D, el: HTMLCanvasElement, amount: number): void {
  if (amount === 0) return;
  const radius = Math.max(2, Math.round(amount * 0.0005 * Math.max(el.width, el.height)));
  // Antes era un filtro nativo `blur(r) brightness(1.25)`; el brillo va dentro de blurCanvas().
  const tmp = blurCanvas(el, radius, { brightness: 1.25 });
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = (amount / 100) * 0.55;
  ctx.drawImage(tmp, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

export function applyTiltShift(
  ctx: CanvasRenderingContext2D,
  el: HTMLCanvasElement,
  amount: number,
  center: number,
  band: number,
  orientation: 'h' | 'v',
  // El desenfoque base viene de afuera: main.ts lo cachea por canvas (WeakMap).
  getBlur: (el: HTMLCanvasElement, radius: number) => HTMLCanvasElement,
): void {
  if (amount === 0) return;
  const w = el.width, h = el.height;

  // Work in "local" space: axis = dimension along which blur is applied
  const axis = orientation === 'h' ? h : w;
  // Quadratic easing: at 30% → ~4px (1080p), at 50% → ~12px, at 100% → ~49px
  // Keeps the 0-40 range subtle and avoids CSS-blur edge distortion at high values
  const t = amount / 100;
  const radius = Math.max(2, Math.round(t * t * axis * 0.045));
  const feather = axis * 0.10;
  const bandHalf = axis * (band / 200); // half-width of sharp band (band is full % of axis)
  const focusPx = axis * (center / 100);

  const blurred = getBlur(el, radius);

  // Helper: draw a feathered blur strip on one side of the focus band.
  // `near` = edge of feather zone closest to the sharp band
  // `far`  = far edge (image border side)
  // `dir`  = +1 (top/left strip going upward/leftward from near) or -1 (bottom/right)
  function drawFeatheredStrip(near: number, far: number): void {
    if (Math.abs(far - near) < 1) return;

    const strip = document.createElement('canvas');
    strip.width = w; strip.height = h;
    const sc = strip.getContext('2d')!;
    sc.drawImage(blurred, 0, 0);

    // Gradient: transparent at `near` (sharp zone boundary),
    // opaque one feather-width away toward `far` (image edge).
    // Outside the gradient range the canvas API clamps to the nearest stop,
    // so the entire image-edge side stays opaque (full blur).
    const featherFar = near + Math.sign(far - near) * feather;
    const grad = orientation === 'h'
      ? sc.createLinearGradient(0, near, 0, featherFar)
      : sc.createLinearGradient(near, 0, featherFar, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); // transparent at sharp boundary
    grad.addColorStop(1, 'rgba(0,0,0,1)'); // opaque one feather away

    sc.globalCompositeOperation = 'destination-in';
    sc.fillStyle = grad;
    sc.fillRect(0, 0, w, h); // full canvas — gradient clamping handles the rest
    sc.globalCompositeOperation = 'source-over';

    ctx.drawImage(strip, 0, 0);
  }

  // Top/left strip: from image edge to focus band
  const nearTop = focusPx - bandHalf;
  if (nearTop > 0) drawFeatheredStrip(nearTop, 0);

  // Bottom/right strip: from focus band to image edge
  const nearBot = focusPx + bandHalf;
  if (nearBot < axis) drawFeatheredStrip(nearBot, axis);
}

// Máscara de altas luces: sangrado cálido desde luma > 185 (en su lugar).
function halationMask(img: ImageData): void {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (luma > 185) {
      const wt = Math.min(1, (luma - 185) / 70);
      d[i]     = 255 * wt;
      d[i + 1] = 80  * wt;
      d[i + 2] = 20  * wt;
      d[i + 3] = 255 * wt;
    } else {
      d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0;
    }
  }
}

export function applyHalation(ctx: CanvasRenderingContext2D, el: HTMLCanvasElement, amount: number): void {
  if (amount === 0) return;
  const radius = Math.max(3, Math.round(amount * 0.0012 * Math.max(el.width, el.height)));
  // La máscara se arma sobre la copia reducida que se va a desenfocar (no sobre
  // la foto completa): el resplandor es ancho y el resultado casi no cambia.
  const blurred = blurCanvas(el, radius, { prepare: halationMask });
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = (amount / 100) * 0.7;
  ctx.drawImage(blurred, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
