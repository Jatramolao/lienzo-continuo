// Grano con peso en las sombras (completo en negros, 40 % en blancos), igual que en la app de
// presets, pero determinista: el ruido sale de un hash de la posición del píxel, no de Math.random.
// Así la vista previa no "hierve" al redibujar y dos exportaciones de la misma foto son idénticas.
import { GRAIN_LEVELS } from "./processor.ts";
import type { GrainLevel } from "./presets.ts";

/** Ruido uniforme en [-1, 1) a partir de un entero (hash de 32 bits tipo xorshift-multiply). */
function noise(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  n ^= n >>> 16;
  return (n >>> 0) / 0x80000000 - 1;
}

export function applyGrainPixels(d: Uint8ClampedArray, level: GrainLevel, seed = 0): void {
  const amount = GRAIN_LEVELS[level];
  if (amount === 0) return;
  for (let i = 0, p = seed | 0; i < d.length; i += 4, p++) {
    const luma = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    const n = noise(p) * amount * (1 - (luma / 255) * 0.6);
    d[i] = d[i]! + n;
    d[i + 1] = d[i + 1]! + n;
    d[i + 2] = d[i + 2]! + n;
  }
}
