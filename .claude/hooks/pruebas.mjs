// Al terminar: si src/ cambió respecto de main, corre las pruebas y la revisión de teléfono, y no deja
// cerrar con fallas. Lo que ya pasó no se repite mientras no cambie ningún archivo.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { stop_hook_active: retrying, cwd: current } = JSON.parse(readFileSync(0, "utf8"));
const repo = fileURLToPath(new URL("../../", import.meta.url));
const git = (cwd) =>
  spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
  }).stdout?.split("\n") ?? [];
const [common, root] = git(current ?? repo);
// En un worktree de este repo se prueba esa copia; en cualquier otra carpeta, la principal.
const cwd = root && common === git(repo)[0] ? root : repo;
// El formato "spec" repite las fallas al final, que es la parte que se le muestra a Claude.
const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --test-reporter=spec`.trim() };
const run = (cmd, args, environment = env) => spawnSync(cmd, args, { cwd, env: environment, encoding: "utf8", shell: process.platform === "win32" });

/** Lo que decide si hay algo que probar. */
const WATCHED = ["src", "scripts", "public", "index.html", "vite.config.ts", "package.json", "package-lock.json"];
const changed = run("git", ["diff", "--quiet", "origin/main", "--", ...WATCHED]).status !== 0;
const untracked = run("git", ["ls-files", "--others", "--exclude-standard", "--", ...WATCHED]).stdout?.trim();
if (!changed && !untracked) process.exit(0);

// Huella de esos archivos tal como están ahora, con o sin commit.
const files = run("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...WATCHED]).stdout?.trim().split("\n") ?? [];
const hash = createHash("sha256");
for (const f of files) if (existsSync(`${cwd}/${f}`)) hash.update(f).update(readFileSync(`${cwd}/${f}`));
const now = hash.digest("hex");
const cache = `${cwd}/node_modules/.cache`;
const stamp = `${cache}/gafu-pruebas`;
if (existsSync(stamp) && readFileSync(stamp, "utf8") === now) process.exit(0);

const say = (systemMessage) => console.log(JSON.stringify({ systemMessage }));
/** Corta con las fallas a la vista; en el segundo intento deja terminar, pero queda avisado. */
function fail(what, command, result) {
  if (retrying) {
    say(`${what} de Gafu siguen fallando (${command}).`);
    process.exit(0);
  }
  console.error(`${what} de Gafu fallan. Corrígelas antes de terminar:\n${`${result.stdout}${result.stderr}`.slice(-4000)}`);
  process.exit(2);
}

const tests = run("npm", ["test"]);
if (tests.status !== 0) fail("Las pruebas", "npm test", tests);

// Sin dependencias instaladas o sin navegador no se puede abrir la app: se avisa y lo revisa GitHub en el PR.
const phone = existsSync(`${cwd}/node_modules/playwright-core`) ? run("npm", ["run", "telefono"], process.env) : null;
if (!phone || phone.status === 3) {
  say(`No se revisó la versión de teléfono: ${phone ? "no hay Chrome en este equipo" : "falta correr npm install"}. Se revisará en GitHub al abrir el PR.`);
  process.exit(0);
}
if (phone.status !== 0) fail("Las revisiones de teléfono", "npm run telefono", phone);

mkdirSync(cache, { recursive: true });
writeFileSync(stamp, now);
