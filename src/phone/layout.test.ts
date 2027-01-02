import { test } from "node:test";
import assert from "node:assert/strict";
import { currentSlide, drawnSlides, scrollToShow, slideScroll, slideWidth, trackOf } from "./layout.ts";

const W = 390;

test("la diapositiva cabe en el alto y deja asomar la siguiente", () => {
  assert.equal(slideWidth({ width: W, height: 366 }, 4 / 5, 3), 280);
  assert.equal(slideWidth({ width: W, height: 700 }, 4 / 5, 3), Math.floor(W * 0.86));
  assert.equal(slideWidth({ width: W, height: 700 }, 4 / 5, 1), W - 32);
});

test("si caben todas quedan centradas y no hay desplazamiento", () => {
  const t = trackOf(W, 150, 2);
  assert.deepEqual(t, { pad: 45, max: 0 });
});

test("la primera y la última quedan en los extremos; las demás, centradas", () => {
  const t = trackOf(W, 280, 5);
  assert.equal(slideScroll(0, W, 280, t), 0);
  assert.equal(slideScroll(4, W, 280, t), t.max);
  const at = slideScroll(2, W, 280, t);
  assert.equal(t.pad + 2.5 * 280 - at, W / 2);
  for (let i = 0; i < 5; i++) assert.equal(currentSlide(slideScroll(i, W, 280, t), W, 280, 5, t), i);
});

test("se dibuja siempre la misma cantidad y cubre todo lo visible", () => {
  for (const slideW of [200, 280, 335]) {
    const t = trackOf(W, slideW, 20);
    const { count } = drawnSlides(0, W, slideW, 20, t);
    for (let s = 0; s <= t.max; s += 37) {
      const d = drawnSlides(s, W, slideW, 20, t);
      assert.equal(d.count, count);
      assert.ok(d.from * slideW + t.pad <= Math.max(t.pad, s), `falta a la izquierda en ${s}`);
      assert.ok((d.from + d.count) * slideW + t.pad >= Math.min(t.pad + 20 * slideW, s + W), `falta a la derecha en ${s}`);
    }
  }
  assert.deepEqual(drawnSlides(0, W, 280, 3, trackOf(W, 280, 3)), { from: 0, count: 3 });
});

test("una foto que cruza un corte se ve entera al editarla", () => {
  const t = trackOf(W, 280, 5);
  const s = scrollToShow({ x: 420, width: 280 }, 0, W, t);
  assert.ok(t.pad + 420 >= s && t.pad + 700 <= s + W);
});

test("una panorámica más ancha que la pantalla no mueve el lienzo si ya la llena", () => {
  const t = trackOf(W, 280, 5);
  assert.equal(scrollToShow({ x: 0, width: 1400 }, 500, W, t), 500);
  assert.equal(scrollToShow({ x: 560, width: 560 }, 0, W, t), t.pad + 560 - 16);
});
