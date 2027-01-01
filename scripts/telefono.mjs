// Revisa la versión de teléfono en un navegador de verdad, con pantallas y dedos simulados.
// Uso: npm run telefono (compila y revisa) · node scripts/telefono.mjs (revisa lo ya compilado).
// Lo corren las pruebas de GitHub y el hook de cierre de Claude Code cuando cambia el teléfono.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import { preview } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
/** Pantalla útil con las barras del navegador a la vista. */
const SCREENS = {
  "iPhone 390×664": { width: 390, height: 664 },
  "chico 360×560": { width: 360, height: 560 },
  "horizontal 750×340": { width: 750, height: 340 },
};
const MAX_LOAD_KB = 300;
/** Parte mínima de la pantalla para la foto (Color) y el lienzo (Carrusel) en un iPhone. */
const MIN_PHOTO = 0.44;
const MIN_CANVAS = 0.47;
const photo = readFileSync(`${root}public/ejemplo.jpg`);
const photos = (n) => Array.from({ length: n }, (_, i) => ({ name: `foto-${i + 1}.jpg`, mimeType: "image/jpeg", buffer: photo }));

const failures = [];
let total = 0;
function check(where, what, ok, detail = "") {
  total++;
  if (!ok) failures.push(`${where} · ${what}${detail ? `: ${detail}` : ""}`);
}

// ---- Peso de la primera carga: lo que pide index.html, comprimido.
function weigh() {
  const html = readFileSync(`${root}dist/index.html`, "utf8");
  const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
  const kb = files.reduce((sum, f) => sum + gzipSync(readFileSync(`${root}dist${f}`)).length, 0) / 1024;
  check("carga inicial", `bajo ${MAX_LOAD_KB} KB`, files.length > 0 && kb < MAX_LOAD_KB, `${kb.toFixed(0)} KB`);
  return kb;
}

async function open(browser, url, viewport, count) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => void d.accept());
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
  const add = async (n) => {
    await page.setInputFiles("input[type=file]", photos(n));
    await page.waitForFunction(() => document.querySelector(".ph-photo") && !document.querySelector(".ph-toast"));
  };
  const box = async (selector) => (await page.locator(selector).first().boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const title = () => page.locator(".ph-title-main").innerText();
  if (count) await add(count);
  return { context, page, cdp, touch, drag, tab, button, settle, add, box, title, errors };
}

/** Lo que se puede medir en cualquier estado: nada cortado, todo al alcance del dedo y legible. */
async function measure(page, where) {
  const bad = await page.evaluate(() => {
    const out = [];
    const shown = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.opacity !== "0";
    };
    const name = (el) => (el.getAttribute("aria-label") || el.textContent || el.className).trim().slice(0, 40);
    const scope = document.querySelector("dialog[open]") ?? document.querySelector(".phone");
    for (const el of scope.querySelectorAll("button, a, input")) {
      if (!shown(el) || el.type === "file") continue;
      const r = el.getBoundingClientRect();
      // En el mapa cada diapositiva es un atajo: se llega igual deslizando el lienzo.
      const [w, h] = el.matches(".ph-map-slide") ? [24, 44] : el.matches(".ph-grip") ? [44, 24] : el.matches("input[type=text]") ? [44, 24] : [44, 44];
      if (r.width < w - 0.5 || r.height < h - 0.5) out.push(`"${name(el)}" mide ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement;
      if (!walker.currentNode.data.trim() || !shown(el) || el.closest("[aria-hidden=true]")) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 11) out.push(`"${name(el)}" se lee a ${size} px`);
    }
    for (const el of scope.querySelectorAll("input[type=text]")) {
      // Con menos de 16 px, Safari acerca la página al escribir.
      if (parseFloat(getComputedStyle(el).fontSize) < 16) out.push("un campo de texto de menos de 16 px");
    }
    // Lo fijo (barra, pestañas, botones de exportar) tiene que verse entero sin desplazarse.
    for (const el of scope.querySelectorAll(".ph-cta, .ph-outline, .ph-tab, .ph-map-count button, .ph-sq")) {
      const r = el.getBoundingClientRect();
      if (shown(el) && (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5)) out.push(`"${name(el)}" queda fuera de la pantalla`);
    }
    for (const el of scope.querySelectorAll(".ph-panel")) {
      if (innerHeight > innerWidth && el.scrollHeight > el.clientHeight + 1) out.push(`el panel corta ${el.scrollHeight - el.clientHeight} px`);
    }
    if (document.documentElement.scrollWidth > innerWidth) out.push("la página se desplaza hacia el lado");
    return out;
  });
  check(where, "objetivos, textos y bordes", !bad.length, [...new Set(bad)].join("; "));
}

async function screens(browser, url) {
  await Promise.all(
    Object.entries(SCREENS).map(async ([name, viewport]) => {
      const t = await open(browser, url, viewport);
      const { page, tab, button, settle, box } = t;
      const area = viewport.width * viewport.height;
      const seen = (b) => ((Math.min(viewport.width, b.x + b.width) - Math.max(0, b.x)) * (Math.min(viewport.height, b.y + b.height) - Math.max(0, b.y))) / area;
      await measure(page, `${name}, inicio`);
      const cut = await page.evaluate(() => {
        const w = document.querySelector(".ph-welcome");
        return w.scrollHeight - w.clientHeight;
      });
      check(name, "la pantalla inicial cabe", cut <= 1, `faltan ${cut} px`);

      await t.add(7);
      await page.getByRole("button", { name: "Sala Ámbar" }).tap();
      await measure(page, `${name}, Looks`);
      const media = await box(".ph-media");
      await tab("Looks");
      const folds = viewport.height > viewport.width;
      check(name, folds ? "tocar la pestaña abierta pliega el panel" : "girado, el panel no se pliega", (await page.locator(".ph-panel.is-closed").count()) === (folds ? 1 : 0));
      if (folds) await tab("Looks");
      for (const x of ["Ajustes", "Fotos"]) {
        await tab(x);
        await measure(page, `${name}, Color › ${x}`);
        const now = await box(".ph-media");
        check(name, `la foto no salta al abrir ${x}`, now.height === media.height, `${media.height} → ${now.height} px`);
      }
      if (name.startsWith("iPhone")) {
        // La de ejemplo es vertical, 2:3 o parecida: ocupa lo que le permite el alto.
        const share = (media.height * Math.min(media.width, (media.height * 2) / 3)) / area;
        check(name, "la foto manda en Color", share >= MIN_PHOTO, `${(share * 100).toFixed(0)} % de la pantalla`);
      }

      await button("Siguiente").tap();
      await settle();
      const canvas = await box(".ph-track-inner");
      if (name.startsWith("iPhone")) check(name, "el lienzo manda en Carrusel", seen(canvas) >= MIN_CANVAS, `${(seen(canvas) * 100).toFixed(0)} % de la pantalla`);
      await measure(page, `${name}, Diseño`);
      for (const x of ["Fotos", "Formato"]) {
        await tab(x);
        await measure(page, `${name}, Carrusel › ${x}`);
        const now = await box(".ph-track-inner");
        check(name, `el lienzo no salta al abrir ${x}`, now.height === canvas.height, `${canvas.height} → ${now.height} px`);
      }
      await tab("Créditos");
      await settle();
      await measure(page, `${name}, Créditos`);
      await tab("Diseño");
      await page.locator(".ph-map-slide").first().tap();
      await settle();
      const at = await box(".ph-track-inner");
      await page.touchscreen.tap(at.x + 60, at.y + at.height / 2);
      check(name, "tocar una foto la abre", /^Foto \d/.test(await t.title()), await t.title());
      await measure(page, `${name}, foto elegida`);
      await button("Listo").tap();
      await settle();
      await button("Exportar").tap();
      await page.waitForSelector(".ph-export-item img", { timeout: 30_000 });
      await measure(page, `${name}, Exportar`);
      const end = await page.evaluate(() => {
        const f = document.querySelector(".ph-export-foot");
        return Math.max(f.scrollHeight - f.clientHeight, f.getBoundingClientRect().bottom - innerHeight);
      });
      check(name, "Exportar cabe entero", end <= 1, `faltan ${Math.round(end)} px`);
      check(name, "sin errores", !t.errors.length, t.errors.join("; "));
      await t.context.close();
    }),
  );
}

async function colorGestures(browser, url) {
  const where = "gestos en Color";
  const t = await open(browser, url, SCREENS["iPhone 390×664"], 3);
  const { page, drag, touch, box } = t;
  await page.getByRole("button", { name: "Negro Editorial" }).tap();
  await page.waitForFunction(() => !document.querySelector(".ph-badge"), null, { timeout: 15_000 });
  const count = () => page.locator(".ph-count").innerText();
  const m = await box(".ph-media");
  const [cx, cy] = [m.x + m.width / 2, m.y + m.height / 2];

  await drag([[cx + 80, cy]], [[cx - 60, cy]]);
  check(where, "deslizar pasa a la otra foto", (await count()) === "2 / 3", await count());
  await page.waitForFunction(() => !document.querySelector(".ph-badge"), null, { timeout: 15_000 });

  await touch("touchStart", [cx, cy]);
  await page.waitForTimeout(260);
  check(where, "mantener muestra el original", (await page.locator(".ph-badge").allInnerTexts()).includes("Original"));
  await touch("touchEnd");
  await page.waitForTimeout(60);
  check(where, "soltar vuelve al Look", !(await page.locator(".ph-badge").count()));

  await drag([[cx - 30, cy], [cx + 30, cy]], [[cx - 110, cy], [cx + 110, cy]], { release: false });
  const zoomed = await page.locator(".ph-photo-move").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
  await touch("touchEnd");
  check(where, "separar dos dedos acerca la foto", zoomed > 2, `${zoomed.toFixed(2)}×`);
  check(where, "dos dedos no cambian de foto ni acercan la página", (await count()) === "2 / 3" && (await page.evaluate(() => visualViewport.scale)) === 1, await count());

  await t.tab("Fotos");
  await t.button("Quitar esta").tap();
  check(where, "quitar una foto", (await count()) === "2 / 2", await count());
  await t.button("Deshacer").tap();
  check(where, "deshacer la devuelve", (await count()) === "2 / 3", await count());
  check(where, "sin errores", !t.errors.length, t.errors.join("; "));
  await t.context.close();
}

async function carouselGestures(browser, url) {
  const where = "gestos en Carrusel";
  const t = await open(browser, url, SCREENS["iPhone 390×664"], 7);
  const { page, drag, box, title, settle } = t;
  await t.button("Siguiente").tap();
  await settle();
  const scroll = () => page.locator(".ph-scroller").evaluate((el) => Math.round(el.scrollLeft));
  const scale = () => page.evaluate(() => visualViewport.scale);
  const zoom = async () => Number(await page.locator(".ph-dial-input").inputValue());
  const m = await box(".ph-media");
  const cy = m.y + m.height / 2;

  await drag([[300, cy]], [[60, cy]]);
  await settle();
  const at = await scroll();
  check(where, "deslizar sobre una foto recorre el carrusel", at > 150 && (await title()) === "Carrusel", `${at} px`);
  await page.locator(".ph-map-slide").first().tap();
  await settle();
  check(where, "el mapa lleva a la diapositiva", (await scroll()) === 0, `${await scroll()} px`);

  await drag([[120, cy], [180, cy]], [[70, cy], [240, cy]]);
  check(where, "pellizcar una foto la elige y la acerca", (await title()).startsWith("Foto 1") && (await zoom()) > 200, `${await title()}, ${await zoom().catch(() => "sin zoom")} %`);
  check(where, "la página no se acerca", (await scale()) === 1, `${await scale()}×`);
  const before = await zoom();
  await drag([[150, cy]], [[90, cy - 30]]);
  check(where, "con la foto elegida, un dedo la encuadra", (await scroll()) === 0 && (await zoom()) === before, `${await scroll()} px`);
  await t.button("Restablecer").tap();
  check(where, "restablecer el encuadre", (await zoom()) === 100, `${await zoom()} %`);

  await page.touchscreen.tap(330, cy - 90);
  await settle();
  check(where, "tocar otra foto la elige y la muestra entera", !(await title()).startsWith("Foto 1") && (await scroll()) > 0, `${await title()}, ${await scroll()} px`);
  await page.goBack();
  check(where, "Atrás cierra la foto", (await title()) === "Carrusel", await title());
  await settle();

  // Foto suelta: dos dedos la agrandan y la giran.
  await t.tab("Fotos");
  await page.getByRole("button", { name: "Foto del espacio 1", exact: true }).tap();
  await t.button("Dejar suelta").tap();
  await page.getByRole("button", { name: "Foto suelta 1" }).tap();
  await t.button("Ajustar").tap();
  await settle();
  check(where, "ajustar una foto suelta desde el panel", (await title()) === "Foto suelta", await title());
  await t.button("Listo").tap();
  await settle();
  await page.touchscreen.tap(m.x + 26, m.y + m.height - 30);
  check(where, "tocar un espacio vacío ofrece las fotos sin ubicar", (await title()) === "Espacio vacío", await title());
  await page.touchscreen.tap(160, cy + 30);
  check(where, "tocar una foto suelta que está encima la elige", (await title()) === "Foto suelta", await title());
  // Un dedo la baja y el segundo llega después: la foto sigue desde donde quedó.
  const top = () => page.evaluate(() => Math.round(window.Konva.stages[0].findOne((n) => n.getClassName() === "Image" && n.isListening()).getClientRect().y));
  const start = await top();
  await drag([[150, cy]], [[150, cy + 40]], { release: false });
  await t.touch("touchStart", [150, cy + 40], [210, cy + 40]);
  await t.touch("touchMove", [150, cy + 41], [210, cy + 41]);
  await t.touch("touchEnd");
  check(where, "sumar un dedo no devuelve la foto a su lugar anterior", (await top()) > start + 25, `${start} → ${await top()} px`);

  const size = await zoom();
  await drag([[130, cy], [190, cy]], [[110, cy - 70], [210, cy + 70]]);
  check(where, "dos dedos agrandan la foto suelta", (await zoom()) > size + 20, `${size} → ${await zoom()} %`);
  await t.button("Giro").tap();
  check(where, "y la giran", (await zoom()) > 20, `${await zoom()}°`);
  await page.locator(".ph-dial-input").fill("0");
  await page.locator(".ph-dial-input").press("ArrowRight");
  check(where, "el giro sale del ángulo recto con las flechas", (await zoom()) === 1, `${await zoom()}°`);
  await t.tab("Quitar");
  check(where, "quitar cierra la edición", (await title()) === "Carrusel", await title());
  await t.button("Deshacer").tap();
  check(where, "deshacer devuelve la foto suelta", (await page.getByRole("button", { name: "Foto suelta 1" }).count()) === 1);

  // Mover: se elige en el panel y se toca su nuevo lugar en el lienzo.
  await page.getByRole("button", { name: "Foto suelta 1" }).tap();
  await page.locator(".ph-map-slide").first().tap();
  await settle();
  await page.touchscreen.tap(60, cy + 100);
  check(where, "tocar el lienzo ubica la foto elegida", (await page.getByRole("button", { name: "Foto suelta 1" }).count()) === 0);

  await page.locator(".ph-grip").tap();
  check(where, "el tirador pliega el panel", (await box(".ph-panel")).height < 30, `${(await box(".ph-panel")).height} px`);
  await t.tab("Formato");
  check(where, "una pestaña lo vuelve a abrir", (await box(".ph-panel")).height > 100, `${(await box(".ph-panel")).height} px`);

  await page.goBack();
  check(where, "Atrás vuelve a Color", (await title()) === "Color", await title());
  check(where, "sin errores", !t.errors.length, t.errors.join("; "));
  await t.context.close();
}

async function longCarousel(browser, url) {
  const where = "20 diapositivas";
  const t = await open(browser, url, SCREENS["iPhone 390×664"], 8);
  const { page, settle } = t;
  await t.button("Siguiente").tap();
  for (let i = 3; i < 20; i++) await t.button("Añadir una diapositiva").tap();
  await settle();
  check(where, "al añadir se va a la última", (await page.locator(".ph-title-sub").innerText()).startsWith("20 de 20"), await page.locator(".ph-title-sub").innerText());
  await page.locator(".ph-map-slide").nth(3).tap();
  await settle();
  await t.tab("Créditos");
  await settle();
  check(where, "Créditos lleva a la última diapositiva", (await page.locator(".ph-title-sub").innerText()).startsWith("20 de 20"), await page.locator(".ph-title-sub").innerText());
  await t.tab("Diseño");
  await settle();
  const canvases = await page.evaluate(() => [...document.querySelectorAll(".ph-stage canvas")].map((c) => (c.width * c.height) / 1e6));
  const mpx = canvases.reduce((a, b) => a + b, 0);
  check(where, "el lienzo dibuja solo lo cercano", mpx > 0 && mpx < 8, `${mpx.toFixed(1)} Mpx`);
  // Al saltar lejos, el lienzo llega dibujado: el centro de la diapositiva no queda vacío.
  await page.locator(".ph-map-slide").nth(9).tap();
  await settle();
  const covered = await page.evaluate(() => {
    const s = document.querySelector(".ph-stage").getBoundingClientRect();
    return s.left <= 0 && s.right >= innerWidth;
  });
  check(where, "lo que se ve está dibujado", covered);
  check(where, "sin errores", !t.errors.length, t.errors.join("; "));
  await t.context.close();
}

async function exporting(browser, url) {
  const where = "Exportar";
  const t = await open(browser, url, SCREENS["iPhone 390×664"]);
  const { page, button } = t;
  // En vez del menú del teléfono, se anota qué archivos recibe.
  await page.evaluate(() => {
    window.shared = [];
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => {
      const sizes = await Promise.all(files.map(async (f) => `${f.name} ${(await createImageBitmap(f)).width}`));
      window.shared.push(sizes.join(", "));
    };
  });
  await t.add(5);
  await button("Siguiente").tap();
  await t.tab("Formato");
  await page.getByRole("button", { name: /^Horizontal/ }).tap();
  await button("Exportar").tap();
  const shape = await t.box(".ph-export-item");
  check(where, "la vista previa horizontal no se deforma", Math.abs(shape.width / shape.height - 1080 / 566) < 0.02, `${Math.round(shape.width)}×${Math.round(shape.height)}`);
  await button("Cerrar").tap();
  await page.getByRole("button", { name: /^Vertical/ }).tap();
  await button("Exportar").tap();
  const share = async (name) => {
    const before = await page.evaluate(() => window.shared.length);
    await button(name).tap({ timeout: 40_000 });
    await page.waitForFunction((n) => window.shared.length > n, before);
    return page.evaluate(() => window.shared.at(-1));
  };
  const normal = await share("Compartir en Instagram");
  check(where, "comparte las diapositivas en orden, a 1080 px", normal === "gafu_01.jpg 1080, gafu_02.jpg 1080, gafu_03.jpg 1080", normal);
  await page.getByRole("button", { name: /^Alta resolución/ }).tap();
  check(where, "la vista previa sigue a la vista mientras prepara la alta resolución", (await page.locator(".ph-export-item img").count()) === 3);
  const high = await share("Compartir");
  check(where, "y en alta resolución, a 2160 px", high === "gafu_01_2160.jpg 2160, gafu_02_2160.jpg 2160, gafu_03_2160.jpg 2160", high);
  await page.goBack();
  check(where, "Atrás cierra Exportar y sigue en Carrusel", !(await page.locator("dialog[open]").count()) && (await t.title()) === "Carrusel", await t.title());
  check(where, "sin errores", !t.errors.length, t.errors.join("; "));
  await t.context.close();
}

const kb = weigh();
const server = await preview({ root, logLevel: "silent", preview: { host: "127.0.0.1", port: 4873 } });
const installed = [process.env.NAVEGADOR, "/opt/pw-browsers/chromium"].find((p) => p && existsSync(p));
const browser = await chromium.launch(installed ? { executablePath: installed } : { channel: "chrome" }).catch(async (err) => {
  console.error(`Teléfono: no se pudo abrir Chrome. Indica dónde está con NAVEGADOR=<ruta>.\n${err.message.split("\n")[0]}`);
  await server.close();
  // Otro código de salida: el hook distingue "no se pudo revisar" de "algo falla".
  process.exit(3);
});
try {
  const url = server.resolvedUrls.local[0];
  const runs = await Promise.allSettled([screens, colorGestures, carouselGestures, longCarousel, exporting].map((run) => run(browser, url)));
  for (const r of runs) if (r.status === "rejected") failures.push(`se detuvo: ${r.reason.message.split("\n").slice(0, 4).join(" ")}`);
} finally {
  await browser.close();
  await server.close();
}

if (failures.length) {
  console.error(`Teléfono: ${failures.length} de ${total} revisiones fallan.\n${failures.map((f) => `  ✗ ${f}`).join("\n")}`);
  process.exit(1);
}
console.log(`Teléfono: ${total} revisiones bien. Carga inicial: ${kb.toFixed(0)} KB.`);
process.exit(0);
