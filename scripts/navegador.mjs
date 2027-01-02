// Lo que comparten las revisiones en navegador (telefono.mjs y recorridos.mjs): abrir Chrome con la app
// ya compilada, simular los dedos y contar qué falla.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

export const root = fileURLToPath(new URL("../", import.meta.url));

const failures = [];
let total = 0;
export function check(where, what, ok, detail = "") {
  total++;
  if (!ok) failures.push(`${where} · ${what}${detail ? `: ${detail}` : ""}`);
}

/** Abre la app en un teléfono simulado. `setup` corre antes de cargar la página. */
export async function openPhone(browser, url, viewport, setup) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => void d.accept());
  if (setup) await setup(page);
  await page.goto(url);
  const cdp = await context.newCDPSession(page);
  const touch = (type, ...points) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  /** Mueve uno o dos dedos de `from` a `to` en pasos, como una mano. */
  const drag = async (from, to, { hold = 0, steps = 8, release = true } = {}) => {
    await touch("touchStart", from[0]);
    if (from[1]) await touch("touchStart", ...from);
    if (hold) await page.waitForTimeout(hold);
    for (let i = 1; i <= steps; i++) {
      await touch("touchMove", ...from.map((p, k) => [p[0] + ((to[k][0] - p[0]) * i) / steps, p[1] + ((to[k][1] - p[1]) * i) / steps]));
      await page.waitForTimeout(12);
    }
    if (release) await touch("touchEnd");
  };
  const tab = (name) => page.locator(".ph-tab", { hasText: name }).tap();
  const button = (name) => page.getByRole("button", { name, exact: true });
  /** Espera a que el lienzo deje de moverse: el desplazamiento suave tarda distinto en cada equipo. */
  const settle = () =>
    page.evaluate(async () => {
      const at = () => document.querySelector(".ph-scroller")?.scrollLeft ?? 0;
      const wait = (ms) => new Promise((done) => setTimeout(done, ms));
      await wait(150);
      for (let last = at(), still = 0; still < 6; ) {
        await wait(60);
        still = at() === last ? still + 1 : 0;
        last = at();
      }
    });
  const box = async (selector) => (await page.locator(selector).first().boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const title = () => page.locator(".ph-title-main").innerText();
  return { context, page, cdp, touch, drag, tab, button, settle, box, title, errors };
}

/** Corre las revisiones en paralelo y termina el proceso con el resultado. */
export async function runAll(name, port, runs, summary = () => "") {
  const server = await preview({ root, logLevel: "silent", preview: { host: "127.0.0.1", port } });
  const installed = [process.env.NAVEGADOR, "/opt/pw-browsers/chromium"].find((p) => p && existsSync(p));
  const browser = await chromium.launch(installed ? { executablePath: installed } : { channel: "chrome" }).catch(async (err) => {
    console.error(`${name}: no se pudo abrir Chrome. Indica dónde está con NAVEGADOR=<ruta>.\n${err.message.split("\n")[0]}`);
    await server.close();
    // Otro código de salida: el hook distingue "no se pudo revisar" de "algo falla".
    process.exit(3);
  });
  try {
    const url = server.resolvedUrls.local[0];
    const results = await Promise.allSettled(runs.map((run) => run(browser, url)));
    for (const [i, r] of results.entries()) if (r.status === "rejected") failures.push(`${runs[i].name} se detuvo: ${r.reason.message.split("\n").slice(0, 4).join(" ")}`);
  } finally {
    await browser.close();
    await server.close();
  }
  if (failures.length) {
    console.error(`${name}: ${failures.length} de ${total} revisiones fallan.\n${failures.map((f) => `  ✗ ${f}`).join("\n")}`);
    process.exit(1);
  }
  console.log(`${name}: ${total} revisiones bien.${summary()}`);
  process.exit(0);
}
