// Recorridos al azar sobre el reparto de fotos: agregar, mover, soltar, quitar, cambiar de plantilla
// y de número de diapositivas, deshacer. Pase lo que pase, no se pierde ni se repite ninguna foto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addPhotos, canDistribute, distribute, loosenPhoto, movePhoto, nextEmpty, placedIndexes, removePhoto, spareIndexes, withoutImage, type Arrangement, type Slot } from "./arrange.ts";
import { PRESETS, sliceWindows } from "./geometry.ts";
import { TEMPLATES, templateCells } from "./templates.ts";

/** Azar repetible: la misma semilla da siempre el mismo recorrido. */
function dice(seed: number) {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { chance: next, upTo: (n: number) => Math.floor(next() * n), pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]! };
}

/** Si una función cambiara el reparto que recibe, Deshacer devolvería otra cosa: así falla en el acto. */
const freeze = (s: Arrangement): Arrangement => {
  Object.values(s.photos).forEach(Object.freeze);
  s.layers.forEach(Object.freeze);
  return Object.freeze({ photos: Object.freeze(s.photos), layers: Object.freeze(s.layers) as Arrangement["layers"] });
};

type Undo = { state: Arrangement; alive: Set<string> } | null;

const { width, height } = PRESETS.portrait;
const SHAPES = [[3000, 4000], [4000, 3000], [3000, 3000], [6000, 2000], [900, 1600]] as const;

function walk(seed: number, steps: number) {
  const d = dice(seed);
  let made = 0;
  let state = freeze({ photos: {}, layers: [] });
  let undo = null as Undo;
  let alive = new Set<string>();
  let slides = 3;
  let template: (typeof TEMPLATES)[number] | null = TEMPLATES[0]!;
  const log: string[] = [];
  const newId = () => `capa${made++}`;
  const cellCount = () => (template ? templateCells(template, { slideWidth: width, slideHeight: height, slideCount: slides }, 20).length : 0);
  const slots = (): Slot[] => [...Object.keys(state.photos).map((i): Slot => ({ kind: "cell", index: Number(i) })), ...state.layers.map((l): Slot => ({ kind: "layer", id: l.id }))];

  const actions: Record<string, () => void> = {
    agregar() {
      const n = cellCount();
      const start = n && d.chance() < 0.3 ? d.upTo(n) : undefined;
      const incoming = Array.from({ length: 1 + d.upTo(6) }, () => {
        const [naturalWidth, naturalHeight] = d.pick(SHAPES);
        return { imageId: `foto${made++}`, naturalWidth, naturalHeight };
      });
      // Agregar sobre un espacio ocupado es "Cambiar": la que estaba sale.
      const replaced = start === undefined ? undefined : state.photos[start]?.imageId;
      if (replaced) alive.delete(replaced);
      // De a una, como las abre la app.
      incoming.forEach((f, i) => {
        state = freeze({ ...state, photos: addPhotos(state.photos, n, [f], i ? nextEmpty(state.photos, n, start) : start).photos });
        alive.add(f.imageId);
      });
    },
    mover() {
      const n = cellCount();
      if (slots().length && n) state = freeze(movePhoto(state, d.pick(slots()), d.upTo(n), n));
    },
    soltar() {
      const held = Object.keys(state.photos);
      if (held.length) state = freeze(loosenPhoto(state, Number(d.pick(held)), cellCount(), sliceWindows("portrait", slides), newId));
    },
    quitar() {
      const held = Object.keys(state.photos).map(Number);
      if (!held.length) return;
      const i = d.pick(held);
      undo = { state, alive: new Set(alive) };
      alive.delete(state.photos[i]!.imageId);
      state = freeze({ ...state, photos: removePhoto(state.photos, i, cellCount()) });
    },
    quitarEnColor() {
      if (!alive.size) return;
      const id = d.pick([...alive]);
      undo = { state, alive: new Set(alive) };
      alive.delete(id);
      state = freeze(withoutImage(state, id, cellCount()));
    },
    deshacer() {
      if (!undo) return;
      ({ state, alive } = undo);
      undo = null;
    },
    llenar() {
      const n = cellCount();
      const could = canDistribute(state, n);
      state = freeze(distribute(state, n, sliceWindows("portrait", slides), newId));
      assert.ok(!canDistribute(state, n), "después de llenar no queda nada por ubicar");
      if (could && n && placedIndexes(state.photos, n).length < n) assert.equal(spareIndexes(state.photos, n).length + state.layers.length, 0, "no quedan espacios vacíos si había fotos");
    },
    plantilla() {
      template = d.chance() < 0.2 ? null : d.pick(TEMPLATES);
    },
    diapositivas() {
      slides = d.chance() < 0.3 ? d.pick([1, 20]) : 1 + d.upTo(20);
    },
  };

  for (let i = 0; i < steps; i++) {
    const name = d.pick(Object.keys(actions));
    log.push(name);
    const before: Undo = undo;
    actions[name]!();
    // Deshacer vale hasta el siguiente cambio de fotos.
    if (undo === before && !["plantilla", "diapositivas"].includes(name)) undo = null;
    const where = `semilla ${seed}: ${log.join(", ")}`;
    const ids = [...Object.values(state.photos), ...state.layers].map((x) => x.imageId);
    assert.equal(new Set(ids).size, ids.length, `una foto quedó repetida · ${where}`);
    assert.deepEqual([...ids].sort(), [...alive].sort(), `se perdió o sobró una foto · ${where}`);
    assert.ok(Object.keys(state.photos).every((k) => Number.isInteger(Number(k)) && Number(k) >= 0), where);
    assert.ok(state.layers.every((l) => [l.x, l.y, l.scale, l.rotation].every(Number.isFinite) && l.scale > 0), where);
  }
  return log.length;
}

test("2.000 recorridos al azar de 40 acciones: ninguna foto se pierde ni se repite", () => {
  let total = 0;
  for (let seed = 1; seed <= 2000; seed++) total += walk(seed, 40);
  assert.equal(total, 80_000);
});

test("cambiar de plantilla y de número de diapositivas no mueve las fotos", () => {
  const photos = addPhotos({}, 6, Array.from({ length: 30 }, (_, i) => ({ imageId: `f${i}`, naturalWidth: 3000, naturalHeight: 4000 }))).photos;
  const order = () => Object.keys(photos).map(Number).sort((a, b) => a - b).map((i) => photos[i]!.imageId);
  const start = order();
  for (const t of TEMPLATES)
    for (const slideCount of [1, 2, 20]) {
      const n = templateCells(t, { slideWidth: width, slideHeight: height, slideCount }, 20).length;
      assert.equal(placedIndexes(photos, n).length, Math.min(n, 30), t.id);
      assert.equal(spareIndexes(photos, n).length, Math.max(0, 30 - n), t.id);
    }
  assert.deepEqual(order(), start);
});
