// Plantillas de celdas. Cada plantilla es una función pura: dado el tamaño de la
// diapositiva y su número, devuelve los polígonos (en px del lienzo continuo) antes de
// aplicar el espaciado. Algunas celdas cruzan los cortes a propósito para dar continuidad,
// y otras tienen lados diagonales.

import { cellFromPoints, insetPolygon, rectPoints, type Cell, type Point } from "./geometry.ts";

export interface TemplateContext {
  slideWidth: number;
  slideHeight: number;
  slideCount: number;
}

export interface Template {
  id: string;
  name: string;
  description: string;
  cells(ctx: TemplateContext): Point[][];
}

const rect = (x: number, y: number, width: number, height: number): Point[] => rectPoints({ x, y, width, height });

/** Recta que cruza todo el lienzo; `left` y `right` son la altura (fracción de la diapositiva) en cada borde. */
interface Line {
  left: number;
  right: number;
}

const flat = (y: number): Line => ({ left: y, right: y });

/**
 * Franja entre dos rectas, partida en columnas por `xs` (posiciones en unidades de diapositiva,
 * de 0 a n). Los cortes interiores se inclinan `slant` diapositivas entre el borde superior y el
 * inferior; los bordes del lienzo siempre quedan verticales. Que xs empiece en 0 y acabe en n, y
 * que franjas vecinas compartan recta, garantiza la cobertura completa sin huecos ni solapes.
 */
interface Band {
  top: Line;
  bottom: Line;
  xs: number[];
  slant?: number;
}

function bandPolygons({ slideWidth: w, slideHeight: H, slideCount: n }: TemplateContext, bands: Band[]): Point[][] {
  const out: Point[][] = [];
  const yOn = (line: Line, x: number) => (line.left + ((line.right - line.left) * x) / (n * w)) * H;
  for (const { top, bottom, xs, slant = 0 } of bands) {
    const topX = xs.map((u) => u * w);
    const bottomX = xs.map((u, i) => (i > 0 && i < xs.length - 1 ? (u + slant) * w : u * w));
    for (let i = 0; i < xs.length - 1; i++) {
      out.push([
        { x: topX[i]!, y: yOn(top, topX[i]!) },
        { x: topX[i + 1]!, y: yOn(top, topX[i + 1]!) },
        { x: bottomX[i + 1]!, y: yOn(bottom, bottomX[i + 1]!) },
        { x: bottomX[i]!, y: yOn(bottom, bottomX[i]!) },
      ]);
    }
  }
  return out;
}

/** Franjas horizontales de altura relativa `h` (la suma es 1), con cortes verticales en `xs`. */
function bandCells(ctx: TemplateContext, bands: { h: number; xs: number[] }[]): Point[][] {
  let y = 0;
  return bandPolygons(
    ctx,
    bands.map(({ h, xs }) => {
      const band: Band = { top: flat(y), bottom: flat(y + h), xs };
      y += h;
      return band;
    }),
  );
}

/** Cortes en k + offset para cada diapositiva: con offset 0 caen en los bordes; con otro valor cruzan los cortes. */
function offsetXs(n: number, offset: number): number[] {
  const xs = [0];
  for (let k = 0; k < n; k++) {
    const x = k + offset;
    if (x > 0 && x < n && x !== xs[xs.length - 1]) xs.push(x);
  }
  xs.push(n);
  return xs;
}

/** Puentes de media diapositiva centrados en cada corte, separados por rellenos de media diapositiva. */
function bridgeXs(n: number): number[] {
  const xs = [0];
  for (let k = 1; k < n; k++) xs.push(k - 0.25, k + 0.25);
  xs.push(n);
  return xs;
}

/** Inclinación de los cortes de "Tiras inclinadas", en diapositivas entre el borde superior y el inferior. */
const SLANT = 0.3;

/**
 * Posiciones superiores de los cortes que reparten el lienzo en n + 1 tiras del mismo ancho medio.
 * Cada corte se adelanta `slant / 2` para que su posición media (a media altura) caiga justo en
 * i · n/(n+1): así la primera y la última tira, que solo tienen un lado inclinado, no resultan más
 * anchas o estrechas que las del medio. Con n/(n+1) < 1 cada tira interior cruza un corte de diapositiva.
 */
function evenSlantedXs(n: number, slant: number): number[] {
  const step = n / (n + 1);
  return [0, ...Array.from({ length: n }, (_, i) => (i + 1) * step - slant / 2), n];
}

/** Columnas de alto completo y ancho parecido a `target` diapositivas, repartidas en todo el lienzo. */
function evenColumnXs(n: number, target: number): number[] {
  const m = Math.max(1, Math.round(n / target));
  return Array.from({ length: m + 1 }, (_, i) => (i * n) / m);
}

// ---- Plantillas de moda ----------------------------------------------------------------------
// Pensadas para pasarela y lookbook: una foto protagonista de cuerpo entero, detalles de prenda y
// backstage. Van primero en el selector.

const FASHION: Template[] = [
  {
    id: "cover-details",
    name: "Portada + detalles",
    description: "La primera diapositiva es el look completo; después, detalles que cruzan los cortes.",
    cells: ({ slideWidth: w, slideHeight: h, slideCount: n }) => {
      const out: Point[][] = [rect(0, 0, w, h)];
      if (n === 1) return out;
      // Detalles: fila superior desfasada media diapositiva (cruza los cortes) y fila inferior, una por diapositiva.
      const rest = n - 1;
      const top = offsetXs(rest, 0.5).map((u) => 1 + u);
      for (let i = 0; i < top.length - 1; i++) out.push(rect(top[i]! * w, 0, (top[i + 1]! - top[i]!) * w, h * 0.55));
      for (let k = 1; k < n; k++) out.push(rect(k * w, h * 0.55, w, h * 0.45));
      return out;
    },
  },
  {
    id: "look-details",
    name: "Look + 2 detalles",
    description: "En cada diapositiva, el look de cuerpo entero y dos detalles de la prenda a un lado.",
    cells: ({ slideWidth: w, slideHeight: h, slideCount: n }) =>
      Array.from({ length: n }, (_, i) => {
        // Alterna el lado del look para que el carrusel tenga ritmo al deslizar.
        const lookLeft = i % 2 === 0;
        const lookX = i * w + (lookLeft ? 0 : w * 0.38);
        const detX = i * w + (lookLeft ? w * 0.62 : 0);
        return [rect(lookX, 0, w * 0.62, h), rect(detX, 0, w * 0.38, h / 2), rect(detX, h / 2, w * 0.38, h / 2)];
      }).flat(),
  },
  {
    id: "runway-lineup",
    name: "Pasarela",
    description: "Columnas de cuerpo entero, como modelos en fila, que cruzan los cortes.",
    cells: (ctx) => bandCells(ctx, [{ h: 1, xs: evenColumnXs(ctx.slideCount, 0.7) }]),
  },
  {
    id: "backstage-runway",
    name: "Backstage → pasarela",
    description: "Primero una hoja de contactos de backstage; al final, la salida a pasarela a diapositiva completa.",
    cells: ({ slideWidth: w, slideHeight: h, slideCount: n }) => {
      if (n === 1) return [rect(0, 0, w / 2, h / 2), rect(w / 2, 0, w / 2, h / 2), rect(0, h / 2, w, h / 2)];
      const back = Math.ceil(n / 2);
      const out: Point[][] = [];
      // Backstage: tres filas de celdas desfasadas en la parte inicial del lienzo.
      for (const [row, offset] of [[0, 0], [1, 0.5], [2, 0]] as const) {
        const xs = offsetXs(back, offset);
        for (let i = 0; i < xs.length - 1; i++) {
          // Con offset 0 cada fila se parte en dos por diapositiva para que las fotos no queden enormes.
          const parts = offset === 0 ? 2 : 1;
          const seg = (xs[i + 1]! - xs[i]!) / parts;
          for (let p = 0; p < parts; p++) out.push(rect((xs[i]! + p * seg) * w, (row * h) / 3, seg * w, h / 3));
        }
      }
      for (let k = back; k < n; k++) out.push(rect(k * w, 0, w, h));
      return out;
    },
  },
];

export const TEMPLATES: Template[] = [
  ...FASHION,
  {
    id: "one-per-slide",
    name: "Una por diapositiva",
    description: "Una celda del tamaño de cada diapositiva.",
    cells: ({ slideWidth: w, slideHeight: h, slideCount: n }) =>
      Array.from({ length: n }, (_, i) => rect(i * w, 0, w, h)),
  },
  {
    id: "grid-2x2",
    name: "Cuadrícula 2×2",
    description: "Cuatro celdas por diapositiva.",
    cells: ({ slideWidth: w, slideHeight: h, slideCount: n }) =>
      Array.from({ length: n }, (_, i) =>
        [0, 1].flatMap((r) => [0, 1].map((c) => rect(i * w + (c * w) / 2, (r * h) / 2, w / 2, h / 2))),
      ).flat(),
  },
  {
    id: "panorama-strip",
    name: "Panorámica + detalles",
    description: "Una celda panorámica que cruza todos los cortes y una fila de detalles.",
    cells: ({ slideWidth: w, slideHeight: h, slideCount: n }) => [
      rect(0, 0, w * n, h * 0.6),
      ...Array.from({ length: n * 2 }, (_, i) => rect((i * w) / 2, h * 0.6, w / 2, h * 0.4)),
    ],
  },
  {
    id: "staggered",
    name: "Escalonado cruzado",
    description: "Celdas de media diapositiva desplazadas, que enlazan una diapositiva con la siguiente.",
    cells: ({ slideWidth: w, slideHeight: h, slideCount: n }) => {
      const out: Point[][] = [];
      for (let i = 0; i < n; i++) {
        out.push(rect(i * w, 0, w * 0.5, h * 0.5));
        out.push(rect(i * w + w * 0.5, 0, w * 0.5, h * 0.5));
      }
      // Fila inferior: celdas anchas desplazadas media diapositiva, que cruzan los cortes.
      out.push(rect(0, h * 0.5, w * 0.5, h * 0.5));
      for (let i = 0; i < n - 1; i++) out.push(rect(i * w + w * 0.5, h * 0.5, w, h * 0.5));
      out.push(rect(n * w - w * 0.5, h * 0.5, w * 0.5, h * 0.5));
      return out;
    },
  },
  {
    id: "seam-portraits",
    name: "Retratos en los cortes",
    description: "Una celda alta centrada en cada corte: cada foto se reparte entre dos diapositivas.",
    cells: (ctx) => bandCells(ctx, [{ h: 1, xs: offsetXs(ctx.slideCount, 0.5) }]),
  },
  {
    id: "bridges",
    name: "Puentes",
    description: "Fila superior con puentes sobre cada corte y fila inferior desfasada.",
    cells: (ctx) =>
      bandCells(ctx, [
        { h: 0.5, xs: bridgeXs(ctx.slideCount) },
        { h: 0.5, xs: offsetXs(ctx.slideCount, 0.5) },
      ]),
  },
  {
    id: "brick",
    name: "Ladrillo",
    description: "Tres filas desfasadas: la central coincide con las diapositivas y las otras cruzan los cortes.",
    cells: (ctx) =>
      bandCells(ctx, [
        { h: 1 / 3, xs: offsetXs(ctx.slideCount, 0.5) },
        { h: 1 / 3, xs: offsetXs(ctx.slideCount, 0) },
        { h: 1 / 3, xs: offsetXs(ctx.slideCount, 0.5) },
      ]),
  },
  {
    id: "staircase",
    name: "Escalera",
    description: "Cuatro filas con desfase creciente: los cortes de las celdas bajan en diagonal.",
    cells: (ctx) => bandCells(ctx, [0, 0.25, 0.5, 0.75].map((offset) => ({ h: 0.25, xs: offsetXs(ctx.slideCount, offset) }))),
  },
  {
    id: "panorama-bands",
    name: "Franjas panorámicas",
    description: "Dos panorámicas que cruzan todos los cortes y, entre ellas, una fila de detalles desfasada.",
    cells: (ctx) =>
      bandCells(ctx, [
        { h: 0.4, xs: [0, ctx.slideCount] },
        { h: 0.2, xs: offsetXs(ctx.slideCount, 0.5) },
        { h: 0.4, xs: [0, ctx.slideCount] },
      ]),
  },
  {
    id: "slanted-strips",
    name: "Tiras inclinadas",
    description: "Tiras de alto completo con cortes diagonales y el mismo ancho; las interiores cruzan un corte de diapositiva.",
    cells: (ctx) => bandPolygons(ctx, [{ top: flat(0), bottom: flat(1), xs: evenSlantedXs(ctx.slideCount, SLANT), slant: SLANT }]),
  },
  {
    id: "tilted-horizon",
    name: "Horizonte inclinado",
    description: "Una diagonal suave cruza todo el lienzo; arriba, columnas sobre los cortes; abajo, una por diapositiva.",
    cells: (ctx) => {
      const r = Math.min(0.2, 0.1 * ctx.slideCount);
      const horizon: Line = { left: 0.5 + r, right: 0.5 - r };
      return bandPolygons(ctx, [
        { top: flat(0), bottom: horizon, xs: offsetXs(ctx.slideCount, 0.5) },
        { top: horizon, bottom: flat(1), xs: offsetXs(ctx.slideCount, 0) },
      ]);
    },
  },
];

/** Celdas de la plantilla con el espacio entre ellas ya aplicado (`gap` px entre celdas vecinas). */
export function templateCells(template: Template, ctx: TemplateContext, gap: number): Cell[] {
  return template.cells(ctx).map((points) => cellFromPoints(insetPolygon(points, gap / 2)));
}
