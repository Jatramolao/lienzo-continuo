import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { applyPreset, blendPixels, GRAIN_LEVELS } from './processor.ts';
import { PRESETS } from './presets.ts';
import { syntheticImage, fnv1a } from './testImage.ts';

const W = 64, H = 48;
const SRC = syntheticImage(W, H);
const REF_PATH = new URL('./processor.reference.json', import.meta.url);

function run(id: (typeof PRESETS)[number]['id']): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(SRC.length);
  applyPreset(SRC, dst, id, W, H);
  return dst;
}

test('cada preset produce la salida de referencia', () => {
  const current: Record<string, string> = {};
  for (const p of PRESETS) current[p.id] = fnv1a(run(p.id));
  // UPDATE_REF=1 npm test vuelve a grabar las referencias tras un cambio intencional de un preset.
  if (process.env.UPDATE_REF) {
    writeFileSync(REF_PATH, JSON.stringify(current, null, 2) + '\n');
    return;
  }
  const ref = JSON.parse(readFileSync(REF_PATH, 'utf8')) as Record<string, string>;
  assert.deepEqual(current, ref, 'cambió la salida de un preset: si fue intencional, corre UPDATE_REF=1 npm test');
});

test('cada preset conserva el alfa y cambia la imagen', () => {
  for (const p of PRESETS) {
    const out = run(p.id);
    for (let i = 3; i < out.length; i += 4) assert.equal(out[i], SRC[i], `${p.id}: alfa en ${i}`);
    assert.notEqual(fnv1a(out), fnv1a(SRC), `${p.id}: no cambió nada`);
  }
});

test('los presets son deterministas y no modifican la fuente', () => {
  const before = fnv1a(SRC);
  for (const p of PRESETS) assert.equal(fnv1a(run(p.id)), fnv1a(run(p.id)), p.id);
  assert.equal(fnv1a(SRC), before);
});

test('el blanco y negro editorial da R = G = B', () => {
  // hp5 no entra: lleva un tono sepia leve a propósito (papel antiguo).
  for (const id of ['vogue'] as const) {
    const out = run(id);
    for (let i = 0; i < out.length; i += 4) {
      assert.ok(Math.abs(out[i] - out[i + 1]) <= 1 && Math.abs(out[i] - out[i + 2]) <= 1, `${id} en ${i}`);
    }
  }
});

test('blendPixels: 0 da el original, 100 el procesado, 50 el punto medio', () => {
  const proc = run('gucci');
  assert.deepEqual(blendPixels(SRC, proc, 0), SRC);
  const full = blendPixels(SRC, proc, 100);
  for (let i = 0; i < full.length; i++) assert.equal(full[i], (i & 3) === 3 ? SRC[i] : proc[i]);
  const half = blendPixels(SRC, proc, 50);
  for (let i = 0; i < half.length; i++) {
    if ((i & 3) === 3) continue;
    assert.ok(Math.abs(half[i] - (SRC[i] + proc[i]) / 2) <= 1, `posición ${i}`);
  }
});

test('niveles de grano crecientes', () => {
  assert.deepEqual(GRAIN_LEVELS, { none: 0, fine: 5, medium: 12, heavy: 22 });
});
