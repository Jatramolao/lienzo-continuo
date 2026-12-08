import { test } from "node:test";
import assert from "node:assert/strict";
import { LOOKS } from "./looks.ts";
import { isLookDefault, parseSettings, settingsFromLook, settingsKey } from "./settings.ts";

test("ajustes desde un Look copian su receta", () => {
  for (const l of LOOKS) {
    const s = settingsFromLook(l.id);
    assert.deepEqual([s.intensity, s.grain, s.orton, s.halation], [l.intensity, l.grain, l.orton, l.halation]);
    assert.ok(isLookDefault(s));
  }
});

test("la clave cambia con cualquier ajuste", () => {
  const s = settingsFromLook("piel-real");
  const keys = new Set([
    settingsKey(s),
    settingsKey({ ...s, intensity: s.intensity - 1 }),
    settingsKey({ ...s, grain: "heavy" }),
    settingsKey({ ...s, orton: 99 }),
    settingsKey({ ...s, halation: 99 }),
    settingsKey(settingsFromLook("plata-cruda")),
  ]);
  assert.equal(keys.size, 6);
});

test("parseSettings acepta lo válido y rechaza lo demás", () => {
  const s = settingsFromLook("etereo");
  assert.deepEqual(parseSettings(JSON.parse(JSON.stringify(s))), s);
  assert.deepEqual(parseSettings({ ...s, intensity: 140 }), { ...s, intensity: 100 });
  for (const bad of [null, "x", { ...s, lookId: "libra" }, { ...s, grain: "x" }, { ...s, orton: "5" }]) {
    assert.equal(parseSettings(bad), null);
  }
});
