import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES, templateCells } from "./templates.ts";
import { creditLayout, creditLines, EMPTY_CREDITS, parseCredits } from "./credits.ts";

const CTX = (n: number) => ({ slideWidth: 1080, slideHeight: 1350, slideCount: n });
const crosses = (b: { x: number; width: number }, n: number) =>
  Array.from({ length: n - 1 }, (_, k) => (k + 1) * 1080).some((cut) => b.x < cut - 1 && b.x + b.width > cut + 1);

test("las plantillas de moda van primero", () => {
  assert.deepEqual(TEMPLATES.slice(0, 4).map((t) => t.id), ["cover-details", "look-details", "runway-lineup", "backstage-runway"]);
});

test("Portada + detalles: la primera celda es la diapositiva 1 completa y hay detalles que cruzan cortes", () => {
  const t = TEMPLATES.find((x) => x.id === "cover-details")!;
  for (const n of [2, 3, 5]) {
    const cells = templateCells(t, CTX(n), 0);
    assert.deepEqual(cells[0]!.bounds, { x: 0, y: 0, width: 1080, height: 1350 });
    if (n > 2) assert.ok(cells.some((c) => crosses(c.bounds, n)), `n=${n}`);
  }
});

test("Pasarela: columnas de alto completo que cruzan cortes, ni muy anchas ni muy estrechas", () => {
  const t = TEMPLATES.find((x) => x.id === "runway-lineup")!;
  for (const n of [2, 3, 5, 10]) {
    const cells = templateCells(t, CTX(n), 0);
    for (const c of cells) {
      assert.equal(Math.round(c.bounds.height), 1350);
      assert.ok(c.bounds.width >= 1080 * 0.5 && c.bounds.width <= 1080 * 1.1, `n=${n} ancho ${c.bounds.width}`);
    }
    assert.ok(cells.some((c) => crosses(c.bounds, n)), `n=${n}`);
  }
});

test("Backstage → pasarela: la última diapositiva es una celda completa", () => {
  const t = TEMPLATES.find((x) => x.id === "backstage-runway")!;
  for (const n of [2, 3, 6]) {
    const cells = templateCells(t, CTX(n), 0);
    assert.ok(cells.some((c) => c.bounds.x === (n - 1) * 1080 && c.bounds.width === 1080 && c.bounds.height === 1350), `n=${n}`);
  }
});

test("créditos: omite vacíos, respeta el orden y se ubica en la última diapositiva", () => {
  const lines = creditLines({ ...EMPTY_CREDITS, model: " @ana ", event: "Semana de la Moda" });
  assert.deepEqual(lines, [{ label: "MODELO", value: "@ana" }, { label: "EVENTO", value: "Semana de la Moda" }]);
  const l = creditLayout(2, 1080, 1350, 3);
  assert.ok(l.x > 2 * 1080 && l.x < 3 * 1080);
  assert.ok(l.baseline[0]! < l.baseline[1]! && l.baseline[1]! <= 1350);
  assert.equal(creditLines(EMPTY_CREDITS).length, 0);
});

test("parseCredits limpia lo guardado", () => {
  assert.deepEqual(parseCredits(null), EMPTY_CREDITS);
  assert.deepEqual(parseCredits({ model: 5, photo: "x".repeat(200), tone: "dark" }), { ...EMPTY_CREDITS, photo: "x".repeat(80), tone: "dark" });
});
