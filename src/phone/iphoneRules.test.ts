import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { findIphoneIssues } from "./iphoneRules.ts";

test("reglas de iPhone: detectan lo que no funciona y dejan pasar lo demás", () => {
  const bad: [string, string][] = [
    ["src/styles.css", "min-height: 100vh;"],
    ["src/styles.css", "height: calc(100vh - 4rem);"],
    ["src/phone/phone.css", ".ph-chip:hover {"],
    ["src/App.tsx", "window.requestIdleCallback(run);"],
    ["src/phone/motion.tsx", "navigator.vibrate?.(10);"],
    ["src/phone/PhoneCanvas.tsx", "<div onScrollEnd={settle}>"],
    ["src/phone/PhoneCanvas.tsx", 'el.addEventListener("scrollend", settle);'],
  ];
  for (const [file, code] of bad) assert.equal(findIphoneIssues(file, code).length, 1, code);
  const ok: [string, string][] = [
    ["src/styles.css", "min-height: 100dvh;"],
    ["src/styles.css", "/* no usar 100vh */"],
    ["src/desktop/shell.css", ".sh-step:hover {"],
    ["src/desktop/desktop.css", "--dk-tile: clamp(64px, 8.5vh, 112px);"],
    ["src/phone/PhoneCanvas.tsx", "// scrollend no existe en todos los iPhone"],
    ["src/phone/PhoneCanvas.tsx", "onScroll={onScroll}"],
    ["README.md", "height: 100vh;"],
  ];
  for (const [file, code] of ok) assert.deepEqual(findIphoneIssues(file, code), [], code);
});

test("reglas de iPhone: todo src las cumple", () => {
  const src = new URL("../", import.meta.url);
  const files = (readdirSync(src, { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /\.(tsx?|css)$/.test(f) && !/\/iphoneRules(\.test)?\.ts$/.test(f));
  assert.ok(files.length > 20, "no se encontraron los archivos de src");
  assert.deepEqual(
    files.flatMap((f) => findIphoneIssues(`src/${f}`, readFileSync(new URL(f, src), "utf8")).map((i) => `${f}: ${i}`)),
    [],
  );
});
