// Reparto de fotos: qué foto va en cada celda y qué pasa con las que no caben.
//
// Las fotos viven en un único registro por posición. Las posiciones menores que `cellCount` son las
// celdas de la plantilla; de ahí en adelante están las fotos SIN UBICAR: no se ven en el lienzo ni se
// exportan, pero siguen en el carrusel. Por eso una plantilla con menos celdas no pierde fotos y una
// con más las vuelve a mostrar sola, sin guardar nada aparte. Funciones puras.
import { centeredLayer, newPhoto, type Layer, type Photo, type Rect } from "./geometry.ts";

export type Photos = Record<number, Photo>;
/** Un lugar del carrusel: una posición del registro (celda o sin ubicar) o una foto suelta. */
export type Slot = { kind: "layer"; id: string } | { kind: "cell"; index: number };

export interface Arrangement {
  photos: Photos;
  layers: Layer[];
}

type Source = Pick<Photo, "imageId" | "naturalWidth" | "naturalHeight">;

const indexes = (photos: Photos) =>
  Object.keys(photos)
    .map(Number)
    .sort((a, b) => a - b);

/** Posiciones con foto dentro de la plantilla, en orden. */
export const placedIndexes = (photos: Photos, cellCount: number) => indexes(photos).filter((i) => i < cellCount);
/** Posiciones de las fotos sin ubicar, en orden. */
export const spareIndexes = (photos: Photos, cellCount: number) => indexes(photos).filter((i) => i >= cellCount);

const nextSpare = (photos: Photos, cellCount: number) => Math.max(cellCount, ...indexes(photos).map((i) => i + 1));

/** Quita los huecos entre las fotos sin ubicar: así, al sumar celdas, se llenan seguidas. */
function compact(photos: Photos, cellCount: number): Photos {
  const out: Photos = {};
  for (const i of placedIndexes(photos, cellCount)) out[i] = photos[i]!;
  spareIndexes(photos, cellCount).forEach((i, n) => (out[cellCount + n] = photos[i]!));
  return out;
}

/**
 * Suma fotos: la primera va a `startCell` (y reemplaza a la que hubiera), las demás a las celdas
 * vacías que siguen, y las que no caben quedan sin ubicar. `last` es la última celda que recibió una.
 */
export function addPhotos(photos: Photos, cellCount: number, incoming: Source[], startCell?: number): { photos: Photos; last: number } {
  const out = { ...photos };
  const queue = incoming.map((f) => newPhoto(f.imageId, f.naturalWidth, f.naturalHeight));
  const start = startCell !== undefined && startCell >= 0 && startCell < cellCount ? startCell : undefined;
  let last = -1;
  const place = (i: number) => {
    out[i] = queue.shift()!;
    last = i;
  };
  if (start !== undefined && queue.length) place(start);
  for (let n = 0; n < cellCount && queue.length; n++) {
    const i = ((start ?? 0) + n) % cellCount;
    if (!out[i]) place(i);
  }
  while (queue.length) out[nextSpare(out, cellCount)] = queue.shift()!;
  return { photos: out, last };
}

/** Primer espacio vacío desde `start`, dando la vuelta; undefined si están todos ocupados. */
export function nextEmpty(photos: Photos, cellCount: number, start = 0): number | undefined {
  for (let n = 0; n < cellCount; n++) {
    const i = (start + n) % cellCount;
    if (!photos[i]) return i;
  }
  return undefined;
}

/** Lleva la foto de `from` a la posición `to`. Si ahí había otra, cambian de lugar. */
export function movePhoto(state: Arrangement, from: Slot, to: number, cellCount: number): Arrangement {
  const photos = { ...state.photos };
  const target = photos[to];
  if (from.kind === "cell") {
    const moved = photos[from.index];
    if (!moved || from.index === to) return state;
    photos[to] = moved;
    if (target) photos[from.index] = target;
    else delete photos[from.index];
    return { photos: compact(photos, cellCount), layers: state.layers };
  }
  const layer = state.layers.find((l) => l.id === from.id);
  if (!layer) return state;
  // Una foto suelta no deja un lugar equivalente: la que estaba en la celda pasa a sin ubicar.
  if (target) photos[nextSpare(photos, cellCount)] = target;
  photos[to] = newPhoto(layer.imageId, layer.naturalWidth, layer.naturalHeight);
  return { photos: compact(photos, cellCount), layers: state.layers.filter((l) => l !== layer) };
}

/** Saca una foto del carrusel. */
export function removePhoto(photos: Photos, index: number, cellCount: number): Photos {
  const { [index]: _removed, ...rest } = photos;
  return compact(rest, cellCount);
}

/** Saca del todo una foto, esté donde esté. Si deja un espacio vacío, lo ocupa la primera sin ubicar. */
export function withoutImage(state: Arrangement, imageId: string, cellCount: number): Arrangement {
  let next: Arrangement = { photos: state.photos, layers: state.layers.filter((l) => l.imageId !== imageId) };
  for (const i of placedIndexes(state.photos, cellCount)) {
    if (next.photos[i]?.imageId !== imageId) continue;
    next = { ...next, photos: removePhoto(next.photos, i, cellCount) };
    const spare = spareIndexes(next.photos, cellCount).find((s) => next.photos[s]!.imageId !== imageId);
    if (spare !== undefined) next = movePhoto(next, { kind: "cell", index: spare }, i, cellCount);
  }
  const photos = Object.fromEntries(Object.entries(next.photos).filter(([, p]) => p.imageId !== imageId));
  return { ...next, photos: compact(photos, cellCount) };
}

/**
 * Crea fotos sueltas repartidas entre las diapositivas: cada una va a la que tiene menos, y las que
 * comparten diapositiva se ordenan en una grilla para no taparse. Las que ya estaban cuentan como
 * lugares ocupados, pero no se mueven: la nueva puede cubrir parte de ellas, nunca todo.
 */
export function spreadLayers(incoming: Source[], existing: Layer[], windows: Rect[], newId: () => string): Layer[] {
  const counts = windows.map(
    (w) => existing.filter((l) => {
      const a = (l.rotation * Math.PI) / 180;
      const cx = l.x + (l.scale * (l.naturalWidth * Math.cos(a) - l.naturalHeight * Math.sin(a))) / 2;
      return cx >= w.x && cx < w.x + w.width;
    }).length,
  );
  const before = [...counts];
  const assigned = incoming.map(() => {
    const s = counts.indexOf(Math.min(...counts));
    counts[s]!++;
    return s;
  });
  return incoming.map((f, n) => {
    const s = assigned[n]!;
    const w = windows[s]!;
    const total = before[s]! + assigned.filter((a) => a === s).length;
    const order = before[s]! + assigned.slice(0, n).filter((a) => a === s).length;
    const cols = Math.ceil(Math.sqrt(total));
    const box = { width: w.width / cols, height: w.height / Math.ceil(total / cols) };
    const layer = centeredLayer(newId(), f.imageId, f.naturalWidth, f.naturalHeight, box);
    return { ...layer, x: layer.x + w.x + (order % cols) * box.width, y: layer.y + w.y + Math.floor(order / cols) * box.height };
  });
}

/** Deja suelta sobre el lienzo la foto de una posición, más chica que la diapositiva para no tapar la plantilla. */
export function loosenPhoto(state: Arrangement, index: number, cellCount: number, windows: Rect[], newId: () => string): Arrangement {
  const photo = state.photos[index];
  if (!photo) return state;
  const margin = cellCount ? 0.2 : 0;
  const areas = windows.map((w) => ({
    x: w.x + w.width * margin,
    y: w.y + w.height * margin,
    width: w.width * (1 - 2 * margin),
    height: w.height * (1 - 2 * margin),
  }));
  return {
    photos: removePhoto(state.photos, index, cellCount),
    layers: [...state.layers, ...spreadLayers([photo], state.layers, areas, newId)],
  };
}

/** ¿Hay algo que `distribute` pueda ubicar? */
export function canDistribute({ photos, layers }: Arrangement, cellCount: number): boolean {
  const spare = spareIndexes(photos, cellCount).length;
  if (!cellCount) return spare > 0;
  return placedIndexes(photos, cellCount).length < cellCount && spare + layers.length > 0;
}

/**
 * Ubica de una vez lo que está fuera de la plantilla: llena las celdas vacías con las fotos sin
 * ubicar y luego con las sueltas. En el lienzo libre, reparte las sin ubicar entre las diapositivas.
 */
export function distribute(state: Arrangement, cellCount: number, windows: Rect[], newId: () => string): Arrangement {
  if (!cellCount) {
    const spare = spareIndexes(state.photos, 0).map((i) => state.photos[i]!);
    return { photos: {}, layers: [...state.layers, ...spreadLayers(spare, state.layers, windows, newId)] };
  }
  let next = state;
  for (let i = 0; i < cellCount; i++) {
    if (next.photos[i]) continue;
    const spare = spareIndexes(next.photos, cellCount)[0];
    const from: Slot | undefined =
      spare !== undefined ? { kind: "cell", index: spare } : next.layers[0] && { kind: "layer", id: next.layers[0].id };
    if (!from) break;
    next = movePhoto(next, from, i, cellCount);
  }
  return next;
}
