// Cómo se mira el lienzo en escritorio: escala y posición. Funciones puras, en px de pantalla.

/** `auto` elige entre ver todo y llenar el alto; un número es una escala elegida a mano. */
export type View = "auto" | "all" | "height" | number;

export interface Size {
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}

/** Aire alrededor de las diapositivas: arriba va su número, abajo el índice para saltar entre ellas. */
export const PAD = { x: 16, top: 30, bottom: 34 };
/** Si al ver todo las diapositivas quedan más bajas que esta parte del alto útil, se llena el alto. */
const AUTO_MIN_HEIGHT = 0.6;
/** Más allá de esto la foto se ve borrosa: la copia de edición no da para más. */
export const MAX_SCALE = 1.5;
const MIN_SCALE = 0.02;

/** Escalas que hacen caber el carrusel entero o que llenan el alto. */
export function fitScales(box: Size, canvas: Size): { all: number; height: number } {
  const height = Math.max(MIN_SCALE, (box.height - PAD.top - PAD.bottom) / canvas.height);
  const all = Math.max(MIN_SCALE, Math.min(height, (box.width - 2 * PAD.x) / canvas.width));
  return { all, height };
}

/** `preferAll`: en tablets el carrusel se ve siempre entero, porque el dedo encuadra en vez de desplazar. */
export function resolveView(view: View, box: Size, canvas: Size, preferAll = false): { scale: number; mode: "all" | "height" | "custom" } {
  const fit = fitScales(box, canvas);
  if (typeof view === "number") return { scale: clampScale(view, box, canvas), mode: "custom" };
  const mode = view !== "auto" ? view : preferAll || fit.all >= fit.height * AUTO_MIN_HEIGHT ? "all" : "height";
  return { scale: Math.min(MAX_SCALE, fit[mode]), mode };
}

export function clampScale(scale: number, box: Size, canvas: Size): number {
  const min = Math.min(MAX_SCALE, fitScales(box, canvas).all * 0.5);
  return Math.min(MAX_SCALE, Math.max(min, scale));
}

/** Esquina del lienzo dentro de la caja: centrado si cabe, y sin alejarse de los bordes si no. */
export function clampPan(pan: Point, scale: number, box: Size, canvas: Size): Point {
  const axis = (at: number, space: number, size: number, before: number, after: number) => {
    const free = space - before - after - size;
    return free >= -0.5 ? before + Math.max(0, free) / 2 : Math.min(before, Math.max(space - after - size, at));
  };
  return {
    x: axis(pan.x, box.width, canvas.width * scale, PAD.x, PAD.x),
    y: axis(pan.y, box.height, canvas.height * scale, PAD.top, PAD.bottom),
  };
}

/** ¿Queda algo del lienzo fuera de la vista? */
export function overflows(scale: number, box: Size, canvas: Size): { x: boolean; y: boolean } {
  return {
    x: canvas.width * scale > box.width - 2 * PAD.x + 0.5,
    y: canvas.height * scale > box.height - PAD.top - PAD.bottom + 0.5,
  };
}

/** Posición con la que el punto del lienzo que estaba en `at` sigue en `at` tras cambiar de escala. */
export function panForZoom(pan: Point, from: number, to: number, at: Point): Point {
  return { x: at.x - ((at.x - pan.x) * to) / from, y: at.y - ((at.y - pan.y) * to) / from };
}

/** Diapositivas que se ven al menos a medias. */
export function visibleSlides(pan: Point, scale: number, box: Size, slideWidth: number, slideCount: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < slideCount; i++) {
    const center = pan.x + (i + 0.5) * slideWidth * scale;
    if (center >= 0 && center <= box.width) out.push(i);
  }
  return out;
}
