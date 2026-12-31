// Antes de editar: bloquea `ctx.filter` en src/, porque iOS lo ignora sin avisar.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { relative, resolve } from "node:path";
import { findCtxFilter } from "../../src/color/ctxFilter.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const { tool_input: input = {}, cwd = repo } = JSON.parse(readFileSync(0, "utf8"));
const file = relative(repo, resolve(cwd, input.file_path ?? ""))
  .replaceAll("\\", "/")
  .replace(/^\.claude\/worktrees\/[^/]+\//, "");

if (/^src\/.*\.tsx?$/.test(file) && !file.endsWith(".test.ts")) {
  const found = findCtxFilter(input.content ?? input.new_string ?? "");
  if (found.length) {
    console.error(
      `Bloqueado: ctx.filter no funciona en iPhone y no avisa.\n${file}: ${found.join("\n")}\n` +
        "Usa blurCanvas() de src/color/blur.ts.",
    );
    process.exit(2);
  }
}
