import { test } from "node:test";
import assert from "node:assert/strict";
import { applyGrainPixels } from "./grain.ts";
import { syntheticImage, fnv1a } from "./testImage.ts";

test("grano: determinista, sin tocar el alfa, y nulo con 'none'", () => {
  const a = syntheticImage(32, 24), b = syntheticImage(32, 24), c = syntheticImage(32, 24);
  const before = fnv1a(c);
  applyGrainPixels(a, "medium");
  applyGrainPixels(b, "medium");
  applyGrainPixels(c, "none");
  assert.equal(fnv1a(a), fnv1a(b));
  assert.notEqual(fnv1a(a), before);
  assert.equal(fnv1a(c), before);
  const src = syntheticImage(32, 24);
  for (let i = 3; i < a.length; i += 4) assert.equal(a[i], src[i]);
});

test("grano: más fuerte en sombras que en luces", () => {
  const n = 4000;
  const dark = new Uint8ClampedArray(n * 4).fill(40);
  const light = new Uint8ClampedArray(n * 4).fill(215);
  applyGrainPixels(dark, "heavy");
  applyGrainPixels(light, "heavy");
  const spread = (d: Uint8ClampedArray, base: number) => {
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += Math.abs(d[i]! - base);
    return s / n;
  };
  assert.ok(spread(dark, 40) > spread(light, 215) * 1.5);
});
