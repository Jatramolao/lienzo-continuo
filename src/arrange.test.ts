import { test } from "node:test";
import assert from "node:assert/strict";
import { addPhotos, canDistribute, distribute, loosenPhoto, movePhoto, nextEmpty, placedIndexes, removePhoto, spareIndexes, spreadLayers, withoutImage, type Photos } from "./arrange.ts";
import { layerBounds, sliceWindows } from "./geometry.ts";

const src = (...ids: string[]) => ids.map((imageId) => ({ imageId, naturalWidth: 3000, naturalHeight: 4000 }));
const ids = (photos: Photos) => Object.fromEntries(Object.entries(photos).map(([i, p]) => [i, p.imageId]));
const fill = (n: number, cells: number) => addPhotos({}, cells, src(...Array.from({ length: n }, (_, i) => `f${i}`))).photos;
let n = 0;
const newId = () => `l${n++}`;

test("las fotos que no caben quedan sin ubicar y en orden", () => {
  const photos = fill(12, 6);
  assert.deepEqual(placedIndexes(photos, 6), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(spareIndexes(photos, 6).map((i) => photos[i]!.imageId), ["f6", "f7", "f8", "f9", "f10", "f11"]);
});

test("cambiar a una plantilla con menos celdas y volver no pierde ni reordena fotos", () => {
  const photos = fill(6, 6);
  assert.equal(spareIndexes(photos, 3).length, 3);
  assert.deepEqual(placedIndexes(photos, 6).map((i) => photos[i]!.imageId), ["f0", "f1", "f2", "f3", "f4", "f5"]);
});

test("añadir desde una celda la reemplaza y sigue por las vacías", () => {
  const { photos, last } = addPhotos({ ...fill(2, 2) }, 4, src("a", "b", "c", "d"), 1);
  assert.deepEqual(ids(photos), { 0: "f0", 1: "a", 2: "b", 3: "c", 4: "d" });
  assert.equal(last, 3);
});

test("una celda inicial que no existe se ignora", () => {
  assert.deepEqual(ids(addPhotos({}, 2, src("a"), 7).photos), { 0: "a" });
});

test("mover a una celda ocupada intercambia; a una vacía, traslada", () => {
  const state = { photos: fill(4, 3), layers: [] };
  assert.deepEqual(ids(movePhoto(state, { kind: "cell", index: 3 }, 0, 3).photos), { 0: "f3", 1: "f1", 2: "f2", 3: "f0" });
  const two = { photos: fill(1, 3), layers: [] };
  assert.deepEqual(ids(movePhoto(two, { kind: "cell", index: 0 }, 2, 3).photos), { 2: "f0" });
});

test("al quitar una foto sin ubicar no quedan huecos", () => {
  assert.deepEqual(ids(removePhoto(fill(5, 2), 3, 2)), { 0: "f0", 1: "f1", 2: "f2", 3: "f4" });
});

test("una foto suelta que entra a una celda ocupada no borra la que estaba", () => {
  const loose = loosenPhoto({ photos: fill(3, 2), layers: [] }, 2, 2, sliceWindows("portrait", 2), newId);
  assert.equal(loose.layers.length, 1);
  const back = movePhoto(loose, { kind: "layer", id: loose.layers[0]!.id }, 0, 2);
  assert.deepEqual(ids(back.photos), { 0: "f2", 1: "f1", 2: "f0" });
  assert.equal(back.layers.length, 0);
});

test("las fotos sueltas se reparten sin taparse y dentro de su diapositiva", () => {
  const windows = sliceWindows("portrait", 3);
  const boxes = spreadLayers(src(..."abcdefgh"), [], windows, newId).map(layerBounds);
  for (const [i, a] of boxes.entries()) {
    assert.ok(windows.some((w) => a.x >= w.x - 1e-6 && a.x + a.width <= w.x + w.width + 1e-6));
    for (const b of boxes.slice(i + 1)) {
      const overlap = a.x < b.x + b.width - 1e-6 && b.x < a.x + a.width - 1e-6 && a.y < b.y + b.height - 1e-6 && b.y < a.y + a.height - 1e-6;
      assert.ok(!overlap, "dos fotos se tapan");
    }
  }
});

test("repartir llena las celdas vacías y, en el lienzo libre, saca todas de la bandeja", () => {
  const windows = sliceWindows("portrait", 3);
  const free = distribute({ photos: fill(5, 3), layers: [] }, 0, windows, newId);
  assert.deepEqual(free.photos, {});
  assert.equal(free.layers.length, 5);
  assert.ok(canDistribute(free, 4));
  const back = distribute(free, 4, windows, newId);
  assert.equal(placedIndexes(back.photos, 4).length, 4);
  assert.equal(back.layers.length, 1);
  assert.ok(!canDistribute(back, 4));
});

test("sumar fotos sueltas de a una nunca tapa por completo a las anteriores", () => {
  const windows = sliceWindows("portrait", 1);
  let layers = spreadLayers(src("a"), [], windows, newId);
  for (const id of ["b", "c", "d"]) {
    const [added] = spreadLayers(src(id), layers, windows, newId);
    const b = layerBounds(added!);
    for (const a of layers.map(layerBounds)) {
      assert.ok(a.x < b.x - 1 || a.y < b.y - 1 || a.x + a.width > b.x + b.width + 1 || a.y + a.height > b.y + b.height + 1);
    }
    layers = [...layers, added!];
  }
});

test("nextEmpty busca desde un espacio y da la vuelta", () => {
  const photos = { ...fill(2, 2) }; // 0 y 1 ocupados
  assert.equal(nextEmpty(photos, 4, 1), 2);
  assert.equal(nextEmpty({ 2: photos[0]!, 3: photos[1]! }, 4, 2), 0);
  assert.equal(nextEmpty(photos, 2), undefined);
});

test("abrir de a una reparte igual que todas juntas", () => {
  const start = fill(2, 2);
  const all = addPhotos(start, 4, src("a", "b", "c", "d"), 1).photos;
  const one = src("a", "b", "c", "d").reduce((now, f, i) => addPhotos(now, 4, [f], i ? nextEmpty(now, 4, 1) : 1).photos, start);
  assert.deepEqual(ids(one), ids(all));
});

test("sacar una foto del todo: su espacio lo ocupa la primera sin ubicar", () => {
  const photos = fill(4, 2);
  const after = withoutImage({ photos, layers: [] }, "f0", 2);
  assert.deepEqual(ids(after.photos), { 0: "f2", 1: "f1", 2: "f3" });
  assert.deepEqual(ids(photos), { 0: "f0", 1: "f1", 2: "f2", 3: "f3" }, "no toca el original: de ahí sale Deshacer");
});

test("sacar una foto del todo también quita sus copias sueltas", () => {
  const loose = loosenPhoto({ photos: fill(2, 2), layers: [] }, 1, 2, sliceWindows("portrait", 2), newId);
  const after = withoutImage({ ...loose, photos: { ...loose.photos, 1: fill(2, 2)[1]! } }, "f1", 2);
  assert.deepEqual(ids(after.photos), { 0: "f0" });
  assert.equal(after.layers.length, 0);
});
