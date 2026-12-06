import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from './presets.ts';
import { LOOKS, DEFAULT_LOOK, HERO_LOOK } from './looks.ts';

test('presets: ids, slugs y números únicos y correlativos 01-15', () => {
  assert.equal(new Set(PRESETS.map(p => p.id)).size, PRESETS.length);
  assert.equal(new Set(PRESETS.map(p => p.slug)).size, PRESETS.length);
  assert.deepEqual(PRESETS.map(p => p.num), PRESETS.map((_, i) => String(i + 1).padStart(2, '0')));
  for (const p of PRESETS) {
    assert.match(p.slug, /^[a-z0-9-]+$/, p.id);
    assert.ok(p.defaultIntensity > 0 && p.defaultIntensity <= 100, p.id);
  }
});

test('la firma libra sigue fuera de la app', () => {
  assert.ok(!PRESETS.some(p => (p.id as string) === 'libra'));
  assert.ok(!LOOKS.some(l => (l.preset as string) === 'libra'));
});

test('looks: recetas válidas sobre presets existentes', () => {
  const ids = new Set(PRESETS.map(p => p.id));
  assert.equal(new Set(LOOKS.map(l => l.id)).size, LOOKS.length);
  for (const l of LOOKS) {
    assert.ok(ids.has(l.preset), l.id);
    for (const v of [l.intensity, l.orton, l.halation, l.tiltShift]) assert.ok(v >= 0 && v <= 100, l.id);
  }
  assert.ok(LOOKS.some(l => l.id === DEFAULT_LOOK));
  assert.ok(LOOKS.some(l => l.id === HERO_LOOK));
});
