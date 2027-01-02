// Recorridos completos, como los haría una persona: color, carrusel, volver, agregar, quitar, llegar
// al máximo, quedarse sin fotos, exportar. En cada paso se compara lo que hay en la app con lo que
// debería haber, y las imágenes exportadas con lo que se veía en pantalla.
// Uso: npm run recorridos (compila y revisa) · node scripts/recorridos.mjs (revisa lo ya compilado).
//
// Cada foto de prueba es de un color liso distinto: así se sabe cuál es cuál en una miniatura, en el
// lienzo o dentro de un JPG exportado, sin tener que preguntarle a la app.
import { crc32, deflateSync } from "node:zlib";
import { check, openPhone, runAll } from "./navegador.mjs";

const PHONE = { width: 390, height: 664 };

// ---- Fotos de prueba
const LEVELS = [16, 92, 168, 244];
/** 60 colores bien separados; sin grises, para que se note cuándo se aplicó el Look en blanco y negro. */
const PALETTE = LEVELS.flatMap((r) => LEVELS.flatMap((g) => LEVELS.map((b) => [r, g, b]))).filter(([r, g, b]) => !(r === g && g === b));
/** Vertical, horizontal, cuadrada, panorámica y de historia. */
const SHAPES = [
  [900, 1200],
  [1200, 900],
  [1000, 1000],
  [2400, 900],
  [720, 1280],
];

function png([width, height], [r, g, b]) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(pixels, { level: 1 })), chunk("IEND", Buffer.alloc(0))]);
}
const made = new Map();
/** La foto `n`: siempre el mismo color y la misma forma. `big` la hace lenta de abrir. */
function photo(n, big = false) {
  const key = `${n}${big}`;
  const shape = big ? [4000, 3000] : SHAPES[n % SHAPES.length];
  if (!made.has(key)) made.set(key, { name: `foto-${n}.png`, mimeType: "image/png", buffer: png(shape, PALETTE[n]) });
  return made.get(key);
}
const range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);

/** Azar repetible: con la misma semilla, el mismo recorrido. */
function dice(seed) {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { chance: next, upTo: (n) => Math.floor(next() * n), pick: (list) => list[Math.floor(next() * list.length)] };
}

// ---- Dentro de la página
/** Cuenta las copias de fotos que siguen en memoria, anota lo que se comparte y reconoce los colores. */
const instrument = (page) =>
  page.addInitScript((palette) => {
    const create = window.createImageBitmap.bind(window);
    const live = new Set();
    window.createImageBitmap = async (...args) => {
      const bitmap = await create(...args);
      live.add(bitmap);
      return bitmap;
    };
    const close = ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function () {
      live.delete(this);
      return close.call(this);
    };
    window.liveBitmaps = () => live.size;

    const nearest = (r, g, b) => palette.findIndex((c) => Math.abs(c[0] - r) <= 7 && Math.abs(c[1] - g) <= 7 && Math.abs(c[2] - b) <= 7);
    /** Qué foto muestra una miniatura: el color de su centro. */
    window.photoIn = (canvas) => {
      const [r, g, b, a] = canvas.getContext("2d").getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data;
      return a ? nearest(r, g, b) : -1;
    };
    /** Fotos que se ven en cada una de las `n` franjas de una imagen, y si todo es gris. */
    window.photosAcross = (source, n, height = 100) => {
      const c = document.createElement("canvas");
      c.height = height;
      c.width = Math.round((source.width * height) / source.height);
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, 0, 0, c.width, c.height);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      const seen = Array.from({ length: n }, () => new Map());
      let colored = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (Math.max(r, g, b) - Math.min(r, g, b) > 24) colored++;
        // Solo cuenta el interior de una foto: la mezcla de un borde podría parecerse a otra.
        const like = (j) => Math.abs(data[j] - r) + Math.abs(data[j + 1] - g) + Math.abs(data[j + 2] - b) < 12;
        const row = c.width * 4;
        const at = [i - 4, i + 4, i - row, i + row].every((j) => j >= 0 && j < data.length && like(j)) ? nearest(r, g, b) : -1;
        const s = seen[Math.floor((((i / 4) % c.width) * n) / c.width)];
        if (at >= 0) s.set(at, (s.get(at) ?? 0) + 1);
      }
      const area = (c.width / n) * height;
      return { slides: seen.map((s) => [...s].filter(([, k]) => k > area * 0.006).map(([at]) => at).sort((x, y) => x - y)), gray: colored < data.length / 4 / 500 };
    };

    window.shared = [];
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => {
      const out = [];
      for (const f of files) {
        const image = await create(f);
        out.push({ name: f.name, width: image.width, height: image.height, ...window.photosAcross(image, 1) });
        close.call(image);
      }
      window.shared.push(out);
    };
  }, PALETTE);

const show = (v) => JSON.stringify(v)?.replaceAll('"', "") ?? String(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (list) => [...list].sort((a, b) => a - b);

/** Compara lo que hay en la página con lo esperado, dándole tiempo: las fotos se abren y se dibujan en su momento. */
function reader(where, page) {
  const until = async (read, want, seconds = 10) => {
    let got;
    for (const end = Date.now() + seconds * 1000; ; await page.waitForTimeout(50)) {
      got = await read();
      if (same(got, want) || Date.now() > end) return got;
    }
  };
  const expect = async (what, read, want, seconds) => {
    const got = await until(read, want, seconds);
    check(where, what, same(got, want), `esperaba ${show(want)} y hay ${show(got)}`);
  };
  return { until, expect };
}

// ---- Una persona con un teléfono
async function phoneUser(browser, url, where, viewport = PHONE) {
  const t = await openPhone(browser, url, viewport, instrument);
  const { page, button, title } = t;
  const text = (selector) => page.locator(selector).first().innerText();
  /** Abre una pestaña; tocar la que ya está abierta la plegaría. */
  const openTab = async (name) => {
    const tab = page.locator(".ph-tab", { hasText: name });
    if ((await tab.getAttribute("aria-current")) !== "page" || (await page.locator(".ph-panel.is-closed").count())) await tab.tap();
  };
  const { until, expect } = reader(where, page);

  /** Fotos de la tira del paso Color, en orden. */
  const inColor = async () => {
    await openTab("Fotos");
    return page.locator('.ph-strip[aria-label="Fotos del carrusel"] canvas').evaluateAll((all) => all.map(window.photoIn));
  };
  /** Qué hay en cada espacio de la plantilla (null si está vacío), sin ubicar y suelto. */
  const inCarousel = async () => {
    await openTab("Fotos");
    return page.locator('.ph-strip[aria-label="Orden de las fotos"] .ph-thumb:not(.ph-thumb-add)').evaluateAll((all) => {
      const out = { cells: [], spare: [], loose: [] };
      for (const el of all) {
        const canvas = el.querySelector("canvas");
        const label = el.getAttribute("aria-label");
        out[label.startsWith("Foto sin") ? "spare" : label.startsWith("Foto suelta") ? "loose" : "cells"].push(canvas && window.photoIn(canvas));
      }
      return out;
    });
  };
  const add = (...list) => page.setInputFiles("input[type=file]", list.map((n) => (typeof n === "number" ? photo(n) : n)));
  const toCarousel = async () => {
    await button("Siguiente").tap();
    await t.settle();
  };
  const toColor = () => button("Volver a Color").tap();
  const slides = async (n) => {
    for (;;) {
      const now = Number(await text(".ph-map-count output"));
      if (now === n) return;
      await button(now < n ? "Añadir una diapositiva" : "Quitar la última diapositiva").tap();
    }
  };
  const template = async (name) => {
    await openTab("Diseño");
    await page.locator(".ph-template", { hasText: name }).first().tap();
  };
  /** Quita una foto desde Color. */
  const removeInColor = async (position) => {
    await openTab("Fotos");
    await button(`Ver foto ${position}`).tap();
    await button("Quitar esta").tap();
  };
  /** Exporta y devuelve lo que recibiría Instagram, junto con lo que mostraba el mapa en ese momento. */
  const share = async () => {
    const count = Number(await text(".ph-map-count output"));
    const seen = await page.locator(".ph-map-img").evaluate((c, n) => window.photosAcross(c, n), count);
    const before = await page.evaluate(() => window.shared.length);
    await button("Exportar").tap();
    await button("Compartir en Instagram").tap({ timeout: 40_000 });
    await page.waitForFunction((n) => window.shared.length > n, before, { timeout: 30_000 });
    const files = await page.evaluate(() => window.shared.at(-1));
    await button("Cerrar").tap();
    return { count, seen, files };
  };
  /** Exporta y comprueba nombres, orden, medidas, y que salga lo mismo que se veía: ni más ni menos. */
  const exportAndCheck = async (moment, want, { gray = false, height = 1350 } = {}) => {
    const { count, seen, files } = await share();
    check(where, `${moment}: exporta ${count} en orden`, same(files.map((f) => f.name), range(1, count + 1).map((i) => `gafu_${String(i).padStart(2, "0")}.jpg`)), show(files.map((f) => f.name)));
    check(where, `${moment}: todas a 1080×${height}`, files.every((f) => f.width === 1080 && f.height === height), show(files.map((f) => `${f.width}×${f.height}`)));
    if (gray) {
      check(where, `${moment}: todas las fotos llevan el Look`, files.every((f) => f.gray), show(files.map((f) => f.gray)));
      return;
    }
    check(where, `${moment}: sale lo mismo que se veía`, same(files.map((f) => f.slides[0]), seen.slides), `se veía ${show(seen.slides)} y salió ${show(files.map((f) => f.slides[0]))}`);
    const out = sorted(new Set(files.flatMap((f) => f.slides[0])));
    check(where, `${moment}: salen las fotos ubicadas y ninguna más`, same(out, sorted(want)), `esperaba ${show(sorted(want))} y salió ${show(out)}`);
  };
  const finish = async () => {
    check(where, "sin errores", !t.errors.length, [...new Set(t.errors)].join("; "));
    await t.context.close();
  };
  return { ...t, text, openTab, until, expect, inColor, inCarousel, add, toCarousel, toColor, slides, template, removeInColor, exportAndCheck, share, finish, title };
}

/** Ida y vuelta entre los dos pasos, agregando y quitando fotos en cada uno. */
async function idaYVuelta(browser, url) {
  const where = "ida y vuelta";
  const u = await phoneUser(browser, url, where);
  const { page, button, expect } = u;
  const look = () => page.locator('.ph-look[aria-pressed="true"]').innerText();
  const dial = () => page.locator(".ph-dial-input").inputValue();

  await u.add(...range(0, 5));
  await expect("entran 5 fotos en orden", u.inColor, range(0, 5));
  await u.openTab("Looks");
  await page.getByRole("button", { name: "Negro Editorial" }).tap();
  await u.openTab("Ajustes");
  await page.locator(".ph-dial-input").fill("70");

  await u.toCarousel();
  // Con el Look en blanco y negro puesto no se distinguen entre sí: se cuentan.
  await expect("llegan las 5 al carrusel", async () => (await u.inCarousel()).cells.map((c) => c !== null), [true, true, true, true, true, false]);

  await u.toColor();
  await u.openTab("Ajustes");
  await expect("al volver se conserva el ajuste", dial, "70");
  await u.openTab("Looks");
  await expect("y el Look", look, "Negro Editorial");
  await u.add(5, 6, 7);
  await page.getByRole("button", { name: "Original" }).tap();
  await expect("las nuevas se suman al final", u.inColor, range(0, 8));

  await u.toCarousel();
  await expect("llenan el espacio vacío y el resto espera", u.inCarousel, { cells: range(0, 6), spare: [6, 7], loose: [] });

  await page.goBack();
  await expect("Atrás vuelve a Color", u.title, "Color");
  await u.removeInColor(1);
  await expect("al quitar la primera, su lugar lo toma una que esperaba", u.inColor, [6, 1, 2, 3, 4, 5, 7]);
  await u.toCarousel();
  await expect("y así se ve en el carrusel", u.inCarousel, { cells: [6, 1, 2, 3, 4, 5], spare: [7], loose: [] });
  await button("Deshacer").tap();
  await expect("Deshacer sirve también después de avanzar", u.inCarousel, { cells: range(0, 6), spare: [6, 7], loose: [] });

  // Encuadre y créditos: lo hecho en el carrusel sobrevive a pasar por Color.
  await button("Foto del espacio 1").tap();
  await button("Encuadrar").tap();
  await page.locator(".ph-dial-input").fill("250");
  await button("Listo").tap();
  await u.openTab("Créditos");
  await page.locator(".ph-field input").first().fill("@prueba");
  await u.toColor();
  await u.removeInColor(3);
  await expect("quitar otra", u.inColor, [0, 1, 6, 3, 4, 5, 7]);
  await u.add(8, 9);
  await expect("y agregar dos", u.inColor, [0, 1, 6, 3, 4, 5, 7, 8, 9]);
  await u.toCarousel();
  await u.openTab("Créditos");
  await expect("los créditos siguen", () => page.locator(".ph-field input").first().inputValue(), "@prueba");
  await page.locator(".ph-field input").first().fill("");
  await expect("el reparto también", u.inCarousel, { cells: [0, 1, 6, 3, 4, 5], spare: [7, 8, 9], loose: [] });
  await button("Foto del espacio 1").tap();
  await button("Encuadrar").tap();
  await expect("y el encuadre", dial, "250");
  await button("Listo").tap();

  await u.exportAndCheck("con 3 diapositivas", [0, 1, 6, 3, 4, 5]);
  await u.slides(5);
  await expect("dos diapositivas más ubican las que esperaban", async () => (await u.inCarousel()).spare, []);
  const cells = (await u.inCarousel()).cells;
  check(where, "sin cambiar el orden", same(cells.filter((c) => c !== null), [0, 1, 6, 3, 4, 5, 7, 8, 9]), show(cells));
  await u.exportAndCheck("con 5 diapositivas", [0, 1, 6, 3, 4, 5, 7, 8, 9]);

  // El Look se aplica también a las que entraron después.
  await u.toColor();
  await u.openTab("Looks");
  await page.getByRole("button", { name: "Negro Editorial" }).tap();
  await u.add(10);
  await u.toCarousel();
  await u.exportAndCheck("con Look", [], { gray: true });
  await u.finish();
}

/** Hasta el máximo de diapositivas, de vuelta a una, y hasta quedarse sin fotos. */
async function alMaximo(browser, url) {
  const where = "al máximo";
  const u = await phoneUser(browser, url, where);
  const { page, button, expect } = u;
  await u.add(...range(0, 12));
  await u.toCarousel();
  await u.slides(20);
  check(where, "en 20 no se pueden agregar más diapositivas", await button("Añadir una diapositiva").isDisabled());
  const empty = (n) => Array(n).fill(null);
  await expect("12 fotos en 20 diapositivas", u.inCarousel, { cells: [...range(0, 12), ...empty(28)], spare: [], loose: [] });
  await u.exportAndCheck("casi vacío", range(0, 12));

  await u.toColor();
  await u.add(...range(12, 50));
  await expect("entran 50 fotos en orden", u.inColor, range(0, 50));
  await u.toCarousel();
  const full = { cells: range(0, 40), spare: range(40, 50), loose: [] };
  await expect("40 ubicadas y 10 esperando", u.inCarousel, full);
  await u.exportAndCheck("lleno", range(0, 40));

  await u.slides(1);
  check(where, "en 1 no se pueden quitar más", await button("Quitar la última diapositiva").isDisabled());
  await expect("con una diapositiva esperan casi todas", u.inCarousel, { cells: [0], spare: range(1, 50), loose: [] });
  await u.exportAndCheck("una sola", [0]);
  await u.slides(20);
  await expect("volver a 20 deja todo donde estaba", u.inCarousel, full);

  await u.toColor();
  for (const [position, id] of [
    [50, 49],
    [40, 39],
    [1, 0],
  ]) {
    await u.removeInColor(position);
    await expect(`sale la foto ${id}`, async () => (await u.inColor()).includes(id), false);
  }
  await u.toCarousel();
  await expect("los lugares que quedaron libres se llenan", u.inCarousel, { cells: [41, ...range(1, 39), 40], spare: range(42, 49), loose: [] });

  // Quitar todas, una a una, mientras el color todavía se está aplicando.
  await u.toColor();
  await u.openTab("Looks");
  await page.getByRole("button", { name: "Negro Editorial" }).tap();
  await u.openTab("Fotos");
  for (let left = 47; left > 0; left--) await button("Quitar esta").tap();
  await expect("sin fotos vuelve a la pantalla inicial", () => page.locator(".ph-welcome").count(), 1);
  await button("Deshacer").tap();
  await expect("Deshacer recupera la última", async () => (await u.inColor()).length, 1);
  await button("Quitar esta").tap();
  // Al vencer Deshacer se libera la memoria: queda solo la foto de ejemplo de los Looks.
  await expect("no queda ninguna foto en memoria", () => page.evaluate(() => window.liveBitmaps()), 1, 12);

  await u.add(50, 51, 52);
  await u.openTab("Looks");
  await page.getByRole("button", { name: "Original" }).tap();
  await expect("se puede empezar de nuevo", u.inColor, [50, 51, 52]);
  await u.toCarousel();
  await u.slides(2);
  await u.exportAndCheck("al empezar de nuevo", [50, 51, 52]);
  await u.finish();
}

/** Todas las plantillas, fotos sueltas, mover, llenar un espacio, formatos y girar el teléfono. */
async function plantillas(browser, url) {
  const where = "plantillas";
  const u = await phoneUser(browser, url, where);
  const { page, button, expect } = u;
  await u.add(...range(0, 7));
  await u.toCarousel();
  await u.openTab("Diseño");
  const names = (await page.locator(".ph-template-name").allInnerTexts()).filter((n) => n !== "Libre");
  for (const name of names) {
    await u.template(name);
    const { cells, spare, loose } = await u.inCarousel();
    check(where, `"${name}" conserva las 7 en orden`, same([...cells.filter((c) => c !== null), ...spare, ...loose], range(0, 7)), show({ cells, spare, loose }));
    await u.exportAndCheck(`"${name}"`, cells.filter((c) => c !== null));
  }

  await u.template("Libre");
  await expect("en Libre esperan todas", u.inCarousel, { cells: [], spare: range(0, 7), loose: [] });
  check(where, "sin nada a la vista no se puede exportar", await button("Exportar").isDisabled());
  await button("Repartir").tap();
  await expect("repartir las deja sueltas", u.inCarousel, { cells: [], spare: [], loose: range(0, 7) });
  await u.exportAndCheck("Libre", range(0, 7));

  await u.template("Portada + detalles");
  await u.openTab("Diseño");
  await button("Llenar vacíos").tap();
  await expect("volver a una plantilla y llenarla", u.inCarousel, { cells: range(0, 6), spare: [], loose: [6] });
  await button("Foto del espacio 2").tap();
  await button("Foto del espacio 4").tap();
  await expect("intercambiar dos", u.inCarousel, { cells: [0, 3, 2, 1, 4, 5], spare: [], loose: [6] });
  await button("Foto suelta 1").tap();
  await button("Foto del espacio 1").tap();
  await expect("ubicar la suelta sobre otra no la borra", u.inCarousel, { cells: [6, 3, 2, 1, 4, 5], spare: [0], loose: [] });

  await u.toColor();
  await u.removeInColor(7); // la que espera
  await u.removeInColor(1); // la del primer espacio, sin nadie que la reemplace
  await u.toCarousel();
  await expect("quitar desde Color deja el espacio vacío", u.inCarousel, { cells: [null, 3, 2, 1, 4, 5], spare: [], loose: [] });
  const at = await u.box(".ph-track-inner");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.touchscreen.tap(at.x + 80, at.y + at.height / 2)]);
  await chooser.setFiles([photo(20)]);
  await expect("tocar el espacio vacío lo llena", u.inCarousel, { cells: [20, 3, 2, 1, 4, 5], spare: [], loose: [] });

  for (const [name, height] of [
    ["Cuadrado", 1080],
    ["Horizontal", 566],
    ["Vertical", 1350],
  ]) {
    await u.openTab("Formato");
    await page.getByRole("button", { name: new RegExp(`^${name}`) }).tap();
    await u.exportAndCheck(name, [20, 3, 2, 1, 4, 5], { height });
  }

  await page.setViewportSize({ width: 750, height: 340 });
  await expect("girar el teléfono no cambia nada", u.inCarousel, { cells: [20, 3, 2, 1, 4, 5], spare: [], loose: [] });
  await u.toColor();
  await u.add(21);
  await page.setViewportSize(PHONE);
  await expect("agregar girado y volver a enderezar", u.inColor, [20, 3, 2, 1, 4, 5, 21]);
  await u.finish();
}

/** Alguien apurado: avanza, cambia y quita mientras las fotos se abren; toca dos veces; abre archivos rotos. */
async function apurado(browser, url) {
  const where = "con apuro";
  const u = await phoneUser(browser, url, where);
  const { page, button, expect } = u;
  const broken = { name: "rota.jpg", mimeType: "image/jpeg", buffer: Buffer.from("esto no es una foto") };

  await u.add(...range(0, 8).map((n) => photo(n, true)));
  await page.waitForSelector(".ph-photo");
  check(where, "la primera se ve mientras se abren las demás", (await page.locator(".ph-toast").count()) === 1);
  await button("Siguiente").tap();
  check(where, "no se exporta a medio abrir", await button("Exportar").isDisabled());
  await u.template("Una por diapositiva");
  await button("Añadir una diapositiva").tap();
  await u.toColor();
  await u.removeInColor(1);
  await page.waitForFunction(() => !/Abriendo/.test(document.body.innerText), null, { timeout: 30_000 });
  await expect("quitar una mientras se abren las demás", async () => sorted(await u.inColor()), range(1, 8));
  await u.toCarousel();
  await expect("con la plantilla elegida en el camino", async () => (await u.inCarousel()).cells.length, 4);
  await expect("están todas", async () => sorted(Object.values(await u.inCarousel()).flat()), range(1, 8));

  await u.toColor();
  await u.add(10, broken, 11);
  await expect("una foto rota no detiene a las demás", async () => sorted(await u.inColor()), [...range(1, 8), 10, 11]);
  await expect("y se avisa cuál es", async () => (await u.text(".ph-toast")).includes("rota.jpg"), true);
  await button("Cerrar el aviso").tap();

  // Dos tandas seguidas, sin esperar la primera; y la misma foto repetida a propósito.
  await u.add(photo(12, true), photo(13, true));
  await u.add(14, 14);
  await expect("dos tandas a la vez", async () => sorted(await u.inColor()), [...range(1, 8), 10, 11, 12, 13, 14, 14]);

  await button("Siguiente").dblclick().catch(() => undefined);
  await u.settle();
  await expect("tocar dos veces Siguiente", u.title, "Carrusel");
  if (await page.locator("dialog[open]").count()) await button("Cerrar").tap();

  // Arrepentirse a medio exportar: lo que sale después es lo nuevo, no lo que se estaba preparando.
  await u.slides(3);
  await button("Exportar").tap();
  await page.goBack();
  await expect("Atrás cierra Exportar", () => page.locator("dialog[open]").count(), 0);
  const before = (await u.inCarousel()).cells;
  await button("Foto del espacio 1").tap();
  await button("Quitar").tap();
  const after = (await u.inCarousel()).cells;
  check(where, "quitar en el carrusel deja el espacio libre", same(after, [null, before[1], before[2]]), show([before, after]));
  await u.exportAndCheck("después de arrepentirse", after.filter((c) => c !== null));

  // Recargar: las fotos no se guardan, pero el Look y los créditos sí.
  await u.toColor();
  await u.openTab("Looks");
  await page.getByRole("button", { name: "Etéreo" }).tap();
  await page.reload();
  await expect("al recargar parte de cero", () => page.locator(".ph-welcome").count(), 1);
  await u.add(0, 1);
  await u.openTab("Looks");
  await expect("con el Look que tenía", () => page.locator('.ph-look[aria-pressed="true"]').innerText(), "Etéreo");
  await page.getByRole("button", { name: "Original" }).tap();
  await u.toCarousel();
  await page.goBack();
  await expect("y Atrás sigue funcionando", u.title, "Color");
  await u.finish();
}

/**
 * Muchas fotos livianas, que se abren casi a la vez, y en dos tandas: cada una llega mientras se
 * dibuja la anterior. Aquí se perdía una de cada diez (se liberaba recién llegada).
 */
async function deGolpe(browser, url) {
  const where = "de golpe";
  const u = await phoneUser(browser, url, where);
  const tiny = (n) => ({ name: `${n}.png`, mimeType: "image/png", buffer: png([80, 80], PALETTE[n]) });
  for (const round of [1, 2, 3]) {
    if (round > 1) await u.page.reload();
    await u.add(...range(0, 15).map(tiny));
    await u.add(...range(15, 30).map(tiny));
    await u.page.waitForSelector(".ph-photo");
    await u.expect(`las 30 a la vista, vez ${round}`, async () => sorted(await u.inColor()), range(0, 30), 3);
  }
  await u.finish();
}

/** Cambiar de Look y avanzar enseguida, una y otra vez: el color llega con el carrusel ya a la vista. */
async function cambiaDeLook(browser, url) {
  const where = "cambia de Look";
  const u = await phoneUser(browser, url, where);
  const { page } = u;
  await u.add(...range(0, 6).map((n) => photo(n, true)));
  await u.expect("entran las 6", async () => sorted(await u.inColor()), range(0, 6), 20);
  // Como en un teléfono modesto: con el equipo holgado, lo que se cruza con el dibujo casi no aparece.
  await u.cdp.send("Emulation.setCPUThrottlingRate", { rate: 3 });
  const onCanvas = () => page.locator(".ph-scroller canvas").first().evaluate((c) => window.photosAcross(c, 1).gray);
  for (const [i, look] of ["Etéreo", "Negro Editorial", "Piel Real", "Plata Cruda", "Sala Ámbar", "Negro Editorial"].entries()) {
    await u.openTab("Looks");
    await page.getByRole("button", { name: look }).tap();
    await u.toCarousel();
    await page.waitForTimeout(i * 150);
    if (i < 5) await u.toColor();
  }
  await u.expect("el lienzo termina con el último Look", onCanvas, true, 20);
  await u.exportAndCheck("con el último Look", [], { gray: true });
  await u.toColor();
  await u.openTab("Looks");
  await page.getByRole("button", { name: "Original" }).tap();
  await u.toCarousel();
  await u.expect("y vuelve al original", onCanvas, false);
  await u.exportAndCheck("sin Look", range(0, 6));
  await u.finish();
}

/** El mismo ciclo en el computador: bandeja, teclado, arrastrar y descargar. */
async function escritorio(browser, url) {
  const where = "escritorio";
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await instrument(page);
  await page.goto(url);
  const { expect } = reader(where, page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const step = (name) => page.locator(".sh-steps button", { hasText: name }).click();
  const add = (...list) => page.setInputFiles("#file", list.map((n) => photo(n)));
  const slot = (key) => page.locator(`[data-slot="${key}"]`);
  const inColor = () => page.locator(".dc-strip canvas").evaluateAll((all) => all.map(window.photoIn));
  const inTray = () =>
    page.locator("[data-slot]").evaluateAll((all) => {
      const out = { cells: [], spare: [], loose: [] };
      for (const el of all) {
        const canvas = el.querySelector("canvas");
        const label = el.getAttribute("aria-label");
        out[label.startsWith("Foto sin") ? "spare" : label.startsWith("Foto suelta") ? "loose" : "cells"].push(canvas && window.photoIn(canvas));
      }
      return out;
    });
  const slides = async (n) => {
    for (;;) {
      const now = Number((await page.locator(".dk-btn-primary", { hasText: "Exportar" }).innerText()).match(/\d+/)[0]);
      if (now === n) return;
      await button(now < n ? "Añadir una diapositiva" : "Quitar una diapositiva").click();
    }
  };
  const template = (name) => page.locator(".pn-template", { hasText: name }).click();
  const exportAll = async (n) => {
    await button(`Exportar ${n} JPG`).click();
    await page.waitForSelector(".dk-export-slide[data-state=ready] img");
    return page.locator(".dk-export-slide img").evaluateAll((all) =>
      Promise.all(
        all.map(async (img) => {
          await img.decode();
          const image = await createImageBitmap(img);
          const { slides } = window.photosAcross(image, 1);
          image.close();
          return slides[0];
        }),
      ),
    );
  };

  await add(...range(0, 5));
  await expect("entran 5 fotos en orden", inColor, range(0, 5));
  await button("Armar el carrusel").click();
  await expect("llegan al carrusel en orden", inTray, { cells: [0, 1, 2, 3, 4, null], spare: [], loose: [] });
  await step("Color");
  await add(5, 6, 7);
  await expect("volver y agregar tres", inColor, range(0, 8));
  await step("Carrusel");
  await expect("llenan el vacío y el resto espera", inTray, { cells: range(0, 6), spare: [6, 7], loose: [] });
  await slot("c0").click();
  await page.keyboard.press("Delete");
  await expect("quitar la primera deja su espacio libre", inTray, { cells: [null, 1, 2, 3, 4, 5], spare: [6, 7], loose: [] });
  await button("Llenar los espacios vacíos").click();
  await expect("que se llena con una que esperaba", inTray, { cells: [6, 1, 2, 3, 4, 5], spare: [7], loose: [] });
  await slot("c1").dragTo(slot("c3"));
  await expect("arrastrar intercambia", inTray, { cells: [6, 3, 2, 1, 4, 5], spare: [7], loose: [] });
  await step("Color");
  await expect("el orden es el mismo en Color", inColor, [6, 3, 2, 1, 4, 5, 7]);
  await step("Carrusel");

  await slides(20);
  check(where, "en 20 no se pueden agregar más diapositivas", await button("Añadir una diapositiva").isDisabled());
  await add(...range(10, 50));
  const all = [6, 3, 2, 1, 4, 5, 7, ...range(10, 50)];
  await expect("47 fotos: 40 ubicadas y 7 esperando", inTray, { cells: all.slice(0, 40), spare: all.slice(40), loose: [] });
  const full = await exportAll(20);
  check(where, "lleno exporta 20 y salen las 40 ubicadas", full.length === 20 && same(sorted(new Set(full.flat())), sorted(all.slice(0, 40))), show(full));
  await page.keyboard.press("Escape");
  await slides(1);
  await expect("con una diapositiva esperan casi todas", inTray, { cells: all.slice(0, 1), spare: all.slice(1), loose: [] });
  await slides(20);
  await expect("volver a 20 deja todo donde estaba", inTray, { cells: all.slice(0, 40), spare: all.slice(40), loose: [] });

  // Quitar hasta dejar tres: siempre la primera, y las demás no se mueven de su espacio.
  const left = all.slice(-3);
  for (let n = all.length; n > 3; n--) {
    await page.locator('[data-slot][draggable="true"]').first().click();
    await page.keyboard.press("Delete");
  }
  await expect("quitar 44 deja las tres últimas", inTray, { cells: Array(40).fill(null), spare: left, loose: [] });
  await slides(3);
  await template("Una por diapositiva");
  await button("Llenar los espacios vacíos").click();
  await expect("llenar los espacios vacíos", inTray, { cells: left, spare: [], loose: [] });
  const three = await exportAll(3);
  check(where, "una foto por diapositiva, en orden", same(three, left.map((id) => [id])), show(three));
  const names = [];
  page.on("download", (d) => names.push(d.suggestedFilename()));
  await button("Descargar 3 JPG").click();
  await expect("descarga las tres en orden", async () => names, ["gafu_01.jpg", "gafu_02.jpg", "gafu_03.jpg"]);
  await expect("y avisa", () => page.locator(".dk-export-status span").first().innerText(), "3 imágenes descargadas");
  await button("Descargar en .zip").click();
  await expect("o todas en un .zip", async () => names.at(-1), "gafu_carrusel.zip");
  await page.keyboard.press("Escape");

  for (const rest of [2, 1, 0]) {
    await page.locator('[data-slot][draggable="true"]').first().click();
    await page.keyboard.press("Delete");
    await expect(`quedan ${rest}`, async () => (await inTray()).cells.filter((c) => c !== null).length, rest);
  }
  check(where, "sin fotos no se puede exportar", await button("Exportar 3 JPG").isDisabled());
  await expect("no queda ninguna foto en memoria", () => page.evaluate(() => window.liveBitmaps()), 1);
  await step("Color");
  await add(50, 51);
  await expect("se puede empezar de nuevo", inColor, [50, 51]);
  check(where, "sin errores", !errors.length, [...new Set(errors)].join("; "));
  await context.close();
}

/** Acciones al azar sobre la app completa, comparando después de cada una. */
const alAzar = (seed, steps) =>
  async function alAzar(browser, url) {
    const where = `al azar ${seed}`;
    const u = await phoneUser(browser, url, where);
    const { page, button } = u;
    const d = dice(seed);
    const log = [];
    let alive = [];
    let undo = null;
    let fresh = 0;
    let inCarousel = false;
    const names = ["Libre", "Portada + detalles", "Look + 2 detalles", "Una por diapositiva", "Cuadrícula 2×2", "Tiras inclinadas", "Escalera"];
    const agregar = async () => {
      const n = Math.min(1 + d.upTo(4), PALETTE.length - fresh);
      if (!n) return false;
      const list = range(fresh, (fresh += n));
      await u.add(...list);
      alive.push(...list);
      undo = null;
    };
    const quitar = (id) => {
      undo = [...alive];
      alive = alive.filter((x) => x !== id);
    };
    const deshacer = async () => {
      if (!undo || !(await button("Deshacer").count())) return false;
      await button("Deshacer").tap();
      alive = undo;
      undo = null;
    };
    const color = {
      agregar,
      deshacer,
      async avanzar() {
        await u.toCarousel();
        inCarousel = true;
      },
      async quitar() {
        const order = await u.inColor();
        const i = d.upTo(order.length);
        await u.removeInColor(i + 1);
        quitar(order[i]);
      },
      async look() {
        await u.openTab("Looks");
        await page.getByRole("button", { name: d.pick(["Piel Real", "Plata Cruda", "Sala Ámbar"]) }).tap();
        await page.waitForTimeout(d.upTo(400));
        // De vuelta al original, que es donde se distingue cada foto por su color.
        await page.getByRole("button", { name: "Original" }).tap();
      },
      async mirar() {
        const order = await u.inColor();
        await button(`Ver foto ${1 + d.upTo(order.length)}`).tap();
      },
    };
    const carousel = {
      agregar,
      deshacer,
      async volver() {
        await (d.chance() < 0.5 ? u.toColor() : page.goBack());
        inCarousel = false;
      },
      plantilla: () => u.template(d.pick(names)),
      diapositivas: () => u.slides(d.pick([1, 2, 3, 5, 9])),
      async mover() {
        await u.openTab("Fotos");
        const all = page.locator('.ph-strip[aria-label="Orden de las fotos"] .ph-thumb:not(.ph-thumb-add)');
        const [a, b] = [d.upTo(await all.count()), d.upTo(await all.count())];
        if (!(await all.nth(a).locator("canvas").count()) || a === b) return false;
        const arrange = await u.inCarousel();
        await all.nth(a).tap();
        await all.nth(b).tap();
        // Si no era un lugar válido queda elegida la otra: se suelta tocándola de nuevo.
        const held = page.locator('.ph-strip[aria-label="Orden de las fotos"] .ph-thumb[aria-pressed="true"]');
        if (await held.count()) await held.first().tap();
        if (!same(arrange, await u.inCarousel())) undo = null;
      },
      async soltar() {
        await u.openTab("Fotos");
        const held = page.getByRole("button", { name: /^Foto (del espacio|sin ubicar) / });
        if (!(await held.count())) return false;
        await held.nth(d.upTo(await held.count())).tap();
        await button("Dejar suelta").tap();
        undo = null;
      },
      async quitar() {
        await u.openTab("Fotos");
        const all = page.getByRole("button", { name: /^Foto (del espacio|sin ubicar|suelta) / });
        if (!(await all.count())) return false;
        const one = all.nth(d.upTo(await all.count()));
        const id = await one.locator("canvas").evaluate((c) => window.photoIn(c));
        await one.tap();
        await button("Quitar").tap();
        quitar(id);
      },
      async llenar() {
        await u.openTab("Diseño");
        const fill = page.getByRole("button", { name: /^(Llenar vacíos|Repartir)/ });
        if (!(await fill.count())) return false;
        await fill.tap();
        undo = null;
      },
      async exportar() {
        if (await button("Exportar").isDisabled()) return false;
        const { cells, loose } = await u.inCarousel();
        const placed = cells.filter((c) => c !== null);
        const { files, seen } = await u.share();
        const out = files.map((f) => f.slides[0]);
        check(where, `exporta lo que se ve · ${log.join(", ")}`, same(out, seen.slides), `se veía ${show(seen.slides)} y salió ${show(out)}`);
        // Una suelta puede tapar a otra foto: se exige que no sobre ninguna y, sin sueltas, que no falte.
        const all = new Set(out.flat());
        check(where, `no exporta fotos sin ubicar · ${log.join(", ")}`, [...all].every((id) => placed.includes(id) || loose.includes(id)) && (loose.length > 0 || placed.every((id) => all.has(id))), show({ placed, loose, out }));
      },
    };

    await agregar();
    for (let i = 0; i < steps; i++) {
      // Sin fotos, Color muestra la pantalla inicial: lo único que queda es agregar.
      const actions = inCarousel ? carousel : alive.length ? color : { agregar };
      const name = d.pick(Object.keys(actions));
      if ((await actions[name]()) === false) continue;
      log.push(name);
      const read = inCarousel ? async () => sorted(Object.values(await u.inCarousel()).flat().filter((x) => x !== null)) : alive.length ? async () => sorted(await u.inColor()) : async () => [];
      const got = await u.until(read, sorted(alive));
      check(where, `están todas las fotos · ${log.join(", ")}`, same(got, sorted(alive)), `esperaba ${show(sorted(alive))} y hay ${show(got)}`);
      if (!same(got, sorted(alive)) || u.errors.length) break;
    }
    await u.finish();
  };

const journeys = { idaYVuelta, alMaximo, plantillas, apurado, deGolpe, cambiaDeLook, escritorio };
// Con nombres corre solo esos, y azarN repite o prueba otra semilla: node scripts/recorridos.mjs escritorio azar7
const chosen = process.argv.slice(2);
const names = chosen.length ? chosen : [...Object.keys(journeys), "azar1", "azar2"];
await runAll("Recorridos", 4876, names.map((name) => journeys[name] ?? alAzar(Number(name.replace("azar", "")), 60)));
