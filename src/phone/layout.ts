// Medidas del lienzo del teléfono, en px de pantalla. Funciones puras.
//
// Las diapositivas se recorren con el desplazamiento nativo, pero solo se dibujan las que se ven y
// una a cada lado: con 20 diapositivas, cada cambio de encuadre volvía a pintar el carrusel entero.
import type { Rect } from "../geometry.ts";

export interface Box {
  width: number;
  height: number;
}

/** Margen a los lados del carrusel. */
export const EDGE = 16;
/** Aire sobre y bajo las diapositivas. */
const AIR = 8;
/** Parte del ancho que ocupa como mucho una diapositiva: el resto deja asomar las vecinas. */
const SLIDE_SHARE = 0.86;

/** Ancho de una diapositiva. Entero, para que los cortes caigan en el mismo px al mover el lienzo. */
export function slideWidth(box: Box, ratio: number, slideCount: number): number {
  const byWidth = slideCount === 1 ? box.width - 2 * EDGE : box.width * SLIDE_SHARE;
  return Math.max(60, Math.floor(Math.min(byWidth, (box.height - 2 * AIR) * ratio)));
}

export interface Track {
  /** Espacio antes de la primera diapositiva: si caben todas, quedan centradas. */
  pad: number;
  /** Cuánto se puede desplazar. */
  max: number;
}

export function trackOf(boxWidth: number, slideW: number, slideCount: number): Track {
  const total = slideW * slideCount;
  const pad = Math.max(EDGE, Math.floor((boxWidth - total) / 2));
  return { pad, max: Math.max(0, total + 2 * pad - boxWidth) };
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Desplazamiento que centra la diapositiva `i`, sin pasar de los extremos. */
export const slideScroll = (i: number, boxWidth: number, slideW: number, t: Track) =>
  clamp(t.pad + (i + 0.5) * slideW - boxWidth / 2, 0, t.max);

/** La diapositiva que manda en pantalla: en los extremos, la primera o la última. */
export function currentSlide(scroll: number, boxWidth: number, slideW: number, slideCount: number, t: Track): number {
  if (scroll <= 1) return 0;
  if (scroll >= t.max - 1) return slideCount - 1;
  return clamp(Math.floor((scroll + boxWidth / 2 - t.pad) / slideW), 0, slideCount - 1);
}

/** Diapositivas que se dibujan: las que pueden verse a la vez y una a cada lado. */
export function drawnSlides(scroll: number, boxWidth: number, slideW: number, slideCount: number, t: Track): { from: number; count: number } {
  const count = Math.min(slideCount, Math.ceil(boxWidth / slideW) + 3);
  const from = clamp(Math.floor((scroll - t.pad) / slideW) - 1, 0, slideCount - count);
  return { from, count };
}

/**
 * Desplazamiento con el que se ve entera la foto que se edita (`area`, en px del carrusel ya a
 * escala), aunque cruce un corte. Si es más ancha que la pantalla, basta con que la llene.
 */
export function scrollToShow(area: Pick<Rect, "x" | "width">, scroll: number, boxWidth: number, t: Track): number {
  const left = t.pad + area.x;
  const right = left + area.width;
  if (area.width + 2 * EDGE <= boxWidth) return clamp(left + area.width / 2 - boxWidth / 2, 0, t.max);
  return clamp(clamp(scroll, left - EDGE, right + EDGE - boxWidth), 0, t.max);
}
