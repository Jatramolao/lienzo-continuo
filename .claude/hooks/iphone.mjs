// Antes de editar: bloquea en src/ lo que en iPhone falla sin avisar y las pruebas en Chromium no
// detectan (el filtro del canvas, `100vh`, `:hover` en el teléfono, funciones que Safari no tiene).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { relative, resolve } from "node:path";
import { findCtxFilter } from "../../src/color/ctxFilter.ts";
import { findIphoneIssues } from "../../src/phone/iphoneRules.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const { tool_input: input = {}, cwd = repo } = JSON.parse(readFileSync(0, "utf8"));
const file = relative(repo, resolve(cwd, input.file_path ?? ""))
  .replaceAll("\\", "/")
  .replace(/^\.claude\/worktrees\/[^/]+\//, "");

// Las reglas y sus pruebas nombran lo prohibido.
if (!/^src\/.*\.(tsx?|css)$/.test(file) || file.endsWith(".test.ts") || file === "src/phone/iphoneRules.ts") process.exit(0);

const code = input.content ?? input.new_string ?? "";
const found = [
  ...(file.endsWith(".css") ? [] : findCtxFilter(code).map((line) => `${line}: usar blurCanvas() de src/color/blur.ts`)),
  ...findIphoneIssues(file, code),
];
if (found.length) {
  console.error(`Bloqueado: en iPhone no funciona y no avisa.\n${file}:\n${found.join("\n")}`);
  process.exit(2);
}
