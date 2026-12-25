// Al terminar: si src/ cambió respecto de main, corre las pruebas y no deja cerrar con fallas.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../../", import.meta.url));
// El formato "spec" repite las fallas al final, que es la parte que se le muestra a Claude.
const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --test-reporter=spec`.trim() };
const run = (cmd, args) => spawnSync(cmd, args, { cwd, env, encoding: "utf8", shell: process.platform === "win32" });
const { stop_hook_active: retrying } = JSON.parse(readFileSync(0, "utf8"));

const changed = run("git", ["diff", "--quiet", "origin/main", "--", "src", "package.json"]).status !== 0;
const untracked = run("git", ["ls-files", "--others", "--exclude-standard", "--", "src"]).stdout?.trim();
if (!changed && !untracked) process.exit(0);

const tests = run("npm", ["test"]);
if (tests.status === 0) process.exit(0);

// Segundo intento con fallas: se deja terminar, pero queda avisado.
if (retrying) {
  console.log(JSON.stringify({ systemMessage: "Las pruebas de Gafu siguen fallando (npm test)." }));
  process.exit(0);
}
console.error(`Las pruebas de Gafu fallan. Corrígelas antes de terminar:\n${`${tests.stdout}${tests.stderr}`.slice(-4000)}`);
process.exit(2);
