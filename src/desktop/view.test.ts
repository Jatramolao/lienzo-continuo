import assert from "node:assert/strict";
import { test } from "node:test";
import { PAD, clampPan, clampScale, fitScales, overflows, panForZoom, resolveView, visibleSlides } from "./view.ts";

const box = { width: 1140, height: 690 };
const slides = (n: number) => ({ width: 1080 * n, height: 1350 });

test("ver todo: el carrusel entero cabe en la caja", () => {
  for (const n of [1, 3, 7, 20]) {
    const { all } = fitScales(box, slides(n));
    assert.ok(slides(n).width * all <= box.width - 2 * PAD.x + 1e-6);
    assert.ok(1350 * all <= box.height - PAD.top - PAD.bottom + 1e-6);
  }
});

test("automático: pocas diapositivas se ven enteras; muchas llenan el alto", () => {
  assert.equal(resolveView("auto", box, slides(1)).mode, "all");
  assert.equal(resolveView("auto", box, slides(3)).mode, "all");
  assert.equal(resolveView("auto", box, slides(8)).mode, "height");
  assert.equal(resolveView("auto", box, slides(8), true).mode, "all");
});

test("la posición centra lo que cabe y no deja huecos en lo que no", () => {
  const all = fitScales(box, slides(3)).all;
  const c = clampPan({ x: -500, y: 900 }, all, box, slides(3));
  assert.ok(Math.abs(c.x - (box.width - slides(3).width * all) / 2) < 1e-6);

  const h = fitScales(box, slides(8)).height;
  assert.equal(clampPan({ x: 400, y: 0 }, h, box, slides(8)).x, PAD.x);
  const end = clampPan({ x: -99999, y: 0 }, h, box, slides(8)).x;
  assert.ok(Math.abs(end + slides(8).width * h - (box.width - PAD.x)) < 1e-6);
});

test("acercar deja quieto el punto bajo el cursor", () => {
  const at = { x: 300, y: 200 };
  const pan = { x: -120, y: 30 };
  const next = panForZoom(pan, 0.4, 0.8, at);
  assert.ok(Math.abs((at.x - pan.x) / 0.4 - (at.x - next.x) / 0.8) < 1e-9);
  assert.ok(Math.abs((at.y - pan.y) / 0.4 - (at.y - next.y) / 0.8) < 1e-9);
});

test("la escala a mano tiene tope por ambos lados", () => {
  const fit = fitScales(box, slides(3)).all;
  assert.equal(clampScale(99, box, slides(3)), 1.5);
  assert.equal(clampScale(0.0001, box, slides(3)), fit * 0.5);
});

test("diapositivas a la vista y desborde", () => {
  const h = fitScales(box, slides(8)).height;
  assert.deepEqual(overflows(h, box, slides(8)), { x: true, y: false });
  assert.deepEqual(visibleSlides({ x: PAD.x, y: 0 }, h, box, 1080, 8), [0, 1]);
  const all = fitScales(box, slides(8)).all;
  assert.equal(visibleSlides(clampPan({ x: 0, y: 0 }, all, box, slides(8)), all, box, 1080, 8).length, 8);
});
