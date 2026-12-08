// src/blur.ts — desenfoque propio, sin ctx.filter.
//
// ⚠️ No usar `CanvasRenderingContext2D.filter`: iOS Safari (y todo navegador en
// iPhone, porque todos son WebKit) lo trae desactivado. Asignar ctx.filter no hace
// nada y no avisa: en el iPhone Orton, Tilt-Shift y Halación no desenfocaban y el
// enfoque de salida no hacía nada (bug en producción, 13 oct 2026).
//
// blurCanvas() imita a `filter: blur(Npx)` del canvas: gaussiano de desviación N,
// fuera de la imagen todo es transparente (los bordes pierden opacidad, como en el
// nativo) y el cálculo va en RGBA premultiplicado. Para que funcione igual en todos
// los navegadores es una sola ruta en JS, sin detección de soporte.

/** Tamaños de 3 cajas cuya convolución aproxima un gaussiano de desviación sigma. */
function boxSizesForGauss(sigma: number, n = 3): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wu));
}

// Una pasada de caja (suma corrida, O(1) por píxel sin importar el radio), las 4
// componentes a la vez. `stride` separa dos vecinos del eje (4 en horizontal,
// 4*w en vertical) y `lines`/`lineStep` recorren las filas o columnas. Fuera de
// la imagen vale 0 (transparente).
function boxPass(
  src: Uint8ClampedArray, dst: Uint8ClampedArray,
  len: number, lines: number, stride: number, lineStep: number, r: number,
): void {
  const div = 1 / (2 * r + 1);
  const first = Math.min(r, len - 1);
  for (let line = 0; line < lines; line++) {
    const base = line * lineStep;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    for (let i = 0; i <= first; i++) {
      const o = base + i * stride;
      s0 += src[o]; s1 += src[o + 1]; s2 += src[o + 2]; s3 += src[o + 3];
    }
    for (let x = 0; x < len; x++) {
      const o = base + x * stride;
      dst[o] = s0 * div; dst[o + 1] = s1 * div; dst[o + 2] = s2 * div; dst[o + 3] = s3 * div;
      const add = x + r + 1;
      if (add < len) {
        const a = base + add * stride;
        s0 += src[a]; s1 += src[a + 1]; s2 += src[a + 2]; s3 += src[a + 3];
      }
      const sub = x - r;
      if (sub >= 0) {
        const b = base + sub * stride;
        s0 -= src[b]; s1 -= src[b + 1]; s2 -= src[b + 2]; s3 -= src[b + 3];
      }
    }
  }
}

function premultiply(d: Uint8ClampedArray): void {
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 255) continue;
    const k = a / 255;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
}

function unpremultiply(d: Uint8ClampedArray, brightness: number): void {
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 0) { d[i] = d[i + 1] = d[i + 2] = 0; continue; }
    const k = (255 / a) * brightness;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; // Uint8ClampedArray recorta a 0–255
  }
}

/**
 * Gaussiano (3 cajas) sobre un ImageData, en su lugar. `brightness` multiplica el
 * RGB después del desenfoque, como `blur() brightness()` del filtro nativo.
 */
export function blurImageData(img: ImageData, sigma: number, brightness = 1): void {
  const { width: w, height: h, data } = img;
  if (sigma <= 0 || w === 0 || h === 0) return;
  premultiply(data);
  const tmp = new Uint8ClampedArray(data.length);
  for (const size of boxSizesForGauss(sigma)) {
    const r = (size - 1) / 2;
    boxPass(data, tmp, w, h, 4, w * 4, r);   // horizontal
    boxPass(tmp, data, h, w, w * 4, 4, r);   // vertical
  }
  unpremultiply(data, brightness);
}

export interface BlurOptions {
  /** Multiplica el RGB después del desenfoque, como `blur() brightness(b)`. */
  brightness?: number;
  /**
   * Transforma la imagen (ya reducida) antes de desenfocar. La halación arma aquí
   * su máscara de altas luces: así no recorre la foto entera a resolución completa.
   */
  prepare?: (img: ImageData) => void;
}

/** Factor de reducción según el radio: un gaussiano ancho no tiene detalle fino que perder. */
export function downscaleFor(sigma: number): number {
  return sigma >= 48 ? 8 : sigma >= 24 ? 4 : sigma >= 6 ? 2 : 1;
}

/**
 * Equivalente a dibujar `src` con `ctx.filter = 'blur(<sigma>px)'` (y opcionalmente
 * `brightness(<b>)`). Devuelve un canvas nuevo del mismo tamaño.
 *
 * Con radios grandes se desenfoca una copia reducida (1/2, 1/4 u 1/8) y se vuelve
 * a escalar con suavizado alto: el resultado es casi idéntico y en el teléfono es
 * varias veces más rápido con fotos de 4096 px.
 */
export function blurCanvas(src: HTMLCanvasElement, sigma: number, opts: BlurOptions = {}): HTMLCanvasElement {
  const w = src.width, h = src.height;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  if (w === 0 || h === 0) return out;

  const f = downscaleFor(sigma);
  const sw = Math.max(1, Math.round(w / f)), sh = Math.max(1, Math.round(h / f));

  const work = document.createElement('canvas');
  work.width = sw; work.height = sh;
  const wctx = work.getContext('2d', { willReadFrequently: true })!;
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = 'high';
  wctx.drawImage(src, 0, 0, sw, sh);
  const img = wctx.getImageData(0, 0, sw, sh);
  opts.prepare?.(img);
  blurImageData(img, sigma / f, opts.brightness ?? 1);
  wctx.putImageData(img, 0, 0);

  const octx = out.getContext('2d')!;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(work, 0, 0, w, h);
  return out;
}

// Gaussiano de desviación 0,8 (lo que usaba el enfoque de salida con blur(0.8px)),
// 5 taps. En los bordes se renormaliza con los vecinos que existen, que para una
// foto opaca es lo mismo que el gaussiano nativo con fondo transparente.
const SHARPEN_SIGMA = 0.8;
const K5 = (() => {
  const k = [-2, -1, 0, 1, 2].map((x) => Math.exp(-(x * x) / (2 * SHARPEN_SIGMA * SHARPEN_SIGMA)));
  const s = k.reduce((a, b) => a + b, 0);
  return k.map((v) => v / s);
})();

/** Desenfoque fijo de 0,8 px para la máscara de enfoque (separable, 5×5). */
export function blurForSharpen(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const tmp = new Uint8ClampedArray(src.length);
  const out = new Uint8ClampedArray(src.length);
  const pass = (a: Uint8ClampedArray, b: Uint8ClampedArray, len: number, lines: number, stride: number, lineStep: number) => {
    for (let line = 0; line < lines; line++) {
      const base = line * lineStep;
      for (let x = 0; x < len; x++) {
        let r = 0, g = 0, bl = 0, al = 0, wsum = 0;
        for (let j = -2; j <= 2; j++) {
          const xx = x + j;
          if (xx < 0 || xx >= len) continue;
          const k = K5[j + 2];
          const o = base + xx * stride;
          r += a[o] * k; g += a[o + 1] * k; bl += a[o + 2] * k; al += a[o + 3] * k;
          wsum += k;
        }
        const o = base + x * stride;
        const inv = 1 / wsum;
        b[o] = r * inv; b[o + 1] = g * inv; b[o + 2] = bl * inv; b[o + 3] = al * inv;
      }
    }
  };
  pass(src, tmp, w, h, 4, w * 4);
  pass(tmp, out, h, w, w * 4, 4);
  return out;
}
