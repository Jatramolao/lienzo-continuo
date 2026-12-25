import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { findCtxFilter } from "./ctxFilter.ts";

test("ctx.filter: detecta asignaciones y deja pasar lo que sí funciona", () => {
  for (const bad of ["ctx.filter = 'blur(4px)';", "g.filter='none'", 'ctx["filter"] = x;']) {
    assert.equal(findCtxFilter(bad).length, 1, bad);
  }
  const afterGlob = 'accept="image/*"\nctx.filter = "none";\n{/* nota */}';
  assert.deepEqual(findCtxFilter(afterGlob), ['ctx.filter = "none";']);
  for (const ok of [
    "// no usar ctx.filter = 'blur(4px)'",
    "/*\n ctx.filter = 'none'\n*/",
    "fotos.filter((f) => f.ok)",
    "if (ctx.filter === 'none') return;",
    "el.style.filter = 'blur(4px)';",
  ]) {
    assert.deepEqual(findCtxFilter(ok), [], ok);
  }
});

test("ctx.filter: ningún archivo de src lo usa (iOS lo ignora sin avisar)", () => {
  const src = new URL("../", import.meta.url);
  const files = (readdirSync(src, { recursive: true }) as string[]).filter(
    (f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts"),
  );
  assert.ok(files.length > 10, "no se encontraron los archivos de src");
  const found = files.flatMap((f) => findCtxFilter(readFileSync(new URL(f, src), "utf8")).map((l) => `${f}: ${l}`));
  assert.deepEqual(found, [], "usar blurCanvas() de src/color/blur.ts");
});
