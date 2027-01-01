// Paso Color en escritorio: la foto al tamaño de la ventana, la tira debajo y, a la derecha, Looks y
// ajustes a la vez. Los ajustes valen para todas las fotos; la grande es solo la que se mira.
// No maneja archivos que se sueltan: eso lo hace el contenedor.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from "react";
import { BitmapView } from "../BitmapView.tsx";
import { LOOKS } from "../color/looks.ts";
import { GRAIN_OPTIONS, isLookDefault, settingsFromLook, type ColorSettings } from "../color/settings.ts";
import { getImage } from "../images.ts";
import { PhotoThumb } from "../PhotoThumb.tsx";
import { Slider } from "../ui.tsx";
import "./color.css";

const HINT_KEY = "lienzo:hint-original";
/** Separación entre fotos en "Todas", en px. */
const GAP = 10;
/** Alto mínimo de una foto en "Todas": por debajo no se compara nada y es mejor desplazarse. */
const MIN_ROW = 150;
const SCROLLBAR = 14;

const LOOK_OPTIONS: { id: ColorSettings["lookId"] | null; name: string; desc: string }[] = [
  { id: null, name: "Original", desc: "Las fotos tal como las subiste." },
  ...LOOKS,
];

/** Tamaño interior de un elemento, al día. */
function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      setSize((s) => (s.width === el.offsetWidth && s.height === el.offsetHeight ? s : { width: el.offsetWidth, height: el.offsetHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Reparte las fotos en filas de igual alto, en orden, sin pasar de `width`. */
function toRows(ratios: number[], rowHeight: number, width: number): number[][] {
  const rows: number[][] = [];
  let used = 0;
  ratios.forEach((r, i) => {
    const w = r * rowHeight;
    const row = rows[rows.length - 1];
    if (row && used + GAP + w <= width + 0.5) {
      row.push(i);
      used += GAP + w;
    } else {
      rows.push([i]);
      used = w;
    }
  });
  return rows;
}

/** Mayor valor entre `lo` y `hi` que cumple `ok` (que deja de cumplirse a partir de cierto punto). */
function largest(lo: number, hi: number, ok: (v: number) => boolean): number {
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** El mayor alto de fila con el que caben todas; si sería muy chico, uno cómodo y con desplazamiento. */
function fitAll(ratios: number[], width: number, height: number): { rows: number[][]; rowHeight: number } {
  const total = (h: number, w: number) => {
    const n = toRows(ratios, h, w).length;
    return n * h + (n - 1) * GAP;
  };
  const widest = Math.max(...ratios);
  let w = width;
  let rowHeight = largest(0, Math.min(height, w / widest), (h) => total(h, w) <= height);
  if (rowHeight < MIN_ROW) {
    w = width - SCROLLBAR;
    rowHeight = Math.min(MIN_ROW, w / widest);
  }
  // Con ese alto, filas parejas: 4+4+4 en vez de 5+5+2.
  const count = toRows(ratios, rowHeight, w).length;
  const spare = largest(0, w - widest * rowHeight, (s) => toRows(ratios, rowHeight, w - s).length <= count);
  return { rows: toRows(ratios, rowHeight, w - spare), rowHeight };
}

const isField = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.matches("input, select, textarea"));
/** Lo que usa la barra espaciadora por su cuenta. Un deslizador no: ahí también muestra el original. */
const usesSpace = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.closest("button, a, summary, select, textarea, input:not([type=range])") !== null);

/** La foto elegida, lo más grande que permita el área, sin ampliar más del doble de sus píxeles. */
function OnePhoto({
  bitmap,
  badge,
  comparable,
  onHold,
}: {
  bitmap: ImageBitmap;
  badge: string;
  comparable: boolean;
  onHold: (on: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const area = useSize(ref);
  const max = Math.max(1, 2 / (window.devicePixelRatio || 1));
  const scale = Math.min(area.width / bitmap.width, area.height / bitmap.height, max);
  const release = () => onHold(false);
  return (
    <div ref={ref} className="dc-stage">
      <div
        className={`dc-photo${comparable ? " is-comparable" : ""}`}
        style={{ width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          // Con la captura, mover un poco el puntero no suelta la comparación.
          e.currentTarget.setPointerCapture(e.pointerId);
          onHold(true);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        <BitmapView bitmap={bitmap} className="dc-photo-img" />
        {badge && <span className="dc-badge">{badge}</span>}
      </div>
    </div>
  );
}

/** Todas las fotos a la vez, para ver si el Look le sirve al conjunto. */
function AllPhotos({
  photoIds,
  activeId,
  colored,
  badge,
  onOpen,
}: {
  photoIds: string[];
  activeId: string | undefined;
  colored: boolean;
  badge: string;
  onOpen: (id: string, e: MouseEvent) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const area = useSize(ref);
  const ratios = photoIds.map((id) => {
    const e = getImage(id);
    return e ? e.preview.width / e.preview.height : 1;
  });
  const { rows, rowHeight } = area.width && area.height ? fitAll(ratios, area.width, area.height) : { rows: [], rowHeight: 0 };
  // Copias del tamaño en que se ven, en pocos escalones para no redibujar con cada píxel de ventana.
  const side = (i: number) => {
    const need = rowHeight * Math.max(1, ratios[i]!) * (window.devicePixelRatio || 1);
    return [320, 640, 960, 1280].find((s) => s >= need) ?? 1920;
  };
  return (
    <div className="dc-stage">
      <div ref={ref} className="dc-all dk-scroll" role="group" aria-label="Todas las fotos">
        <div className="dc-all-rows" style={{ gap: GAP }}>
          {rows.map((row) => (
            <div key={photoIds[row[0]!]} className="dc-all-row" style={{ gap: GAP }}>
              {row.map((i) => (
                <button
                  key={photoIds[i]}
                  type="button"
                  className="dc-cell"
                  style={{ width: Math.floor(ratios[i]! * rowHeight), height: Math.floor(rowHeight) }}
                  aria-label={`Ver foto ${i + 1} en grande`}
                  aria-current={photoIds[i] === activeId || undefined}
                  onClick={(e) => onOpen(photoIds[i]!, e)}
                >
                  <PhotoThumb imageId={photoIds[i]!} colored={colored} className="dc-cell-img" side={side(i)} />
                  <span className="dk-tile-num" aria-hidden="true">
                    {i + 1}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
      {badge && <span className="dc-badge">{badge}</span>}
    </div>
  );
}

export function DesktopColor({
  photoIds,
  activeId,
  onActive,
  color,
  onColor,
  gradedKey,
  thumbs,
  grading,
  onAddPhotos,
}: {
  photoIds: string[];
  activeId: string | undefined;
  onActive: (id: string) => void;
  color: ColorSettings | null;
  onColor: (c: ColorSettings | null) => void;
  /** Clave de los ajustes actuales; las copias con otra clave aún no están al día. */
  gradedKey: string | null;
  thumbs: Record<string, string>;
  grading: boolean;
  onAddPhotos: () => void;
}) {
  const [holding, setHolding] = useState(false);
  const [view, setView] = useState<"one" | "all">("one");
  const [hintSeen, setHintSeen] = useState(() => {
    try {
      return localStorage.getItem(HINT_KEY) === "1";
    } catch {
      return false;
    }
  });
  const stripRef = useRef<HTMLDivElement>(null);

  const count = photoIds.length;
  const index = Math.max(0, photoIds.indexOf(activeId ?? ""));
  const shownId = photoIds[index];
  const entry = shownId ? getImage(shownId) : undefined;
  const all = view === "all" && count > 1;
  const comparable = color !== null && entry !== undefined;
  const original = holding && comparable;
  const ready = !color || entry?.graded?.key === gradedKey;
  // Mientras se calcula el ajuste nuevo se sigue viendo la última copia con color, no la original.
  const bitmap = entry ? (color && !original && entry.graded ? entry.graded.bitmap : entry.preview) : null;
  const pending = color !== null && (all ? grading : !ready);
  const badge = original ? "Original" : pending ? "Aplicando color…" : "";

  // La pista larga se acorta después de la primera comparación (al soltar, para no moverse mientras se mira).
  const wasHolding = useRef(false);
  useEffect(() => {
    if (wasHolding.current && !original && !hintSeen) {
      setHintSeen(true);
      try {
        localStorage.setItem(HINT_KEY, "1");
      } catch {
        /* sin almacenamiento la pista vuelve a salir */
      }
    }
    wasHolding.current = original;
  }, [original, hintSeen]);

  const tileAt = (i: number) => stripRef.current?.querySelectorAll<HTMLElement>("[data-photo]")[i];

  useEffect(() => {
    const stop = () => setHolding(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.code === "Space" && comparable && !usesSpace(e.target)) {
        e.preventDefault();
        setHolding(true);
        return;
      }
      const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!dir || all || count < 2 || isField(e.target)) return;
      e.preventDefault();
      const next = index + dir;
      if (next < 0 || next >= count) return;
      // Si el foco estaba en la tira, acompaña a la foto.
      if (stripRef.current?.contains(document.activeElement)) tileAt(next)?.focus();
      onActive(photoIds[next]!);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") stop();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", stop);
    };
  });

  useEffect(() => {
    tileAt(index)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [index, count]);

  const open = (id: string, e: MouseEvent) => {
    onActive(id);
    setView("one");
    // Con teclado (detail 0) el botón de la grilla desaparece: el foco pasa a su ficha en la tira.
    if (e.detail === 0) tileAt(photoIds.indexOf(id))?.focus();
  };
  const patch = (p: Partial<ColorSettings>) => color && onColor({ ...color, ...p });
  const adjust = color ?? { intensity: 0, orton: 0, halation: 0, grain: null };
  const slider = (label: string, key: "intensity" | "orton" | "halation", unit = "") => (
    <div className="dc-slider" style={{ "--v": adjust[key] / 100 } as CSSProperties}>
      <Slider label={label} min={0} max={100} value={adjust[key]} format={(v) => (color ? `${v}${unit}` : "–")} onChange={(v) => patch({ [key]: v })} />
    </div>
  );

  return (
    <div
      className="dc"
      // Un clic de mouse no deja el foco en el botón: si no, la barra espaciadora volvería a apretarlo
      // en vez de mostrar el original. Con teclado el foco se queda donde estaba.
      onClickCapture={(e) => {
        if (e.detail > 0 && e.target instanceof Element) e.target.closest("button")?.blur();
      }}
    >
      {bitmap ? (
        <main className="dc-work">
          {all ? (
            <AllPhotos photoIds={photoIds} activeId={shownId} colored={color !== null && !original} badge={badge} onOpen={open} />
          ) : (
            <OnePhoto bitmap={bitmap} badge={badge} comparable={comparable} onHold={setHolding} />
          )}
          <span className="dc-sr" role="status">
            {badge}
          </span>
          <div className="dc-bar">
            <p className="dc-count">{all ? `${count} fotos` : count > 1 ? `Foto ${index + 1} de ${count}` : "1 foto"}</p>
            <p className="dc-hint">
              {comparable &&
                (hintSeen ? (
                  <>
                    <span className="dc-if-keys">Espacio: ver original</span>
                    <span className="dc-if-touch">{!all && "Mantén presionada: original"}</span>
                  </>
                ) : all ? (
                  <span className="dc-if-keys">Mantén la barra espaciadora para ver los originales</span>
                ) : (
                  <>
                    <span className="dc-if-keys">Mantén la barra espaciadora o presiona la foto para ver el original</span>
                    <span className="dc-if-touch">Mantén presionada la foto para ver el original</span>
                  </>
                ))}
            </p>
            {count > 1 && (
              <div className="dc-seg dc-view" role="group" aria-label="Ver una foto o todas">
                <button type="button" aria-pressed={!all} onClick={() => setView("one")}>
                  Una
                </button>
                <button type="button" aria-pressed={all} onClick={() => setView("all")}>
                  Todas
                </button>
              </div>
            )}
          </div>
          <div ref={stripRef} className="dc-strip dk-scroll" role="group" aria-label="Fotos del carrusel">
            {photoIds.map((id, i) => (
              <button
                key={id}
                type="button"
                data-photo
                className="dk-tile"
                aria-pressed={id === shownId}
                aria-label={`Ver foto ${i + 1}`}
                onClick={(e) => open(id, e)}
              >
                <PhotoThumb imageId={id} colored={color !== null} className="dk-tile-img" />
                <span className="dk-tile-num" aria-hidden="true">
                  {i + 1}
                </span>
              </button>
            ))}
            <button type="button" className="dk-tile dk-tile-empty" onClick={onAddPhotos} aria-label="Añadir fotos" title="Añadir fotos">
              +
            </button>
          </div>
        </main>
      ) : (
        <main className="dc-work dc-empty">
          <div className="dc-empty-box">
            <h2 className="dc-empty-title">Empieza por tus fotos</h2>
            <p className="dc-empty-text">
              Suéltalas aquí o elígelas desde tu computador. El color se elige primero; el carrusel, después.
            </p>
            <button type="button" className="dk-btn dk-btn-primary dc-empty-btn" onClick={onAddPhotos}>
              Elegir fotos
            </button>
            <p className="dk-note dc-empty-privacy">
              Tus fotos no salen de este dispositivo ·{" "}
              <a className="dk-link" href="/privacidad.html">
                Privacidad
              </a>
            </p>
          </div>
        </main>
      )}

      <aside className="dc-panel dk-scroll" aria-label="Color">
        <h2 className="dk-eyebrow" id="dc-look">
          Look · para todas las fotos
        </h2>
        <div className="dc-looks dk-scroll" role="group" aria-labelledby="dc-look">
          {LOOK_OPTIONS.map((o) => (
            <button
              key={o.id ?? "original"}
              type="button"
              className="dc-look"
              aria-pressed={(color?.lookId ?? null) === o.id}
              title={o.desc}
              onClick={() => onColor(o.id ? settingsFromLook(o.id) : null)}
            >
              <span className="dc-look-media">{thumbs[o.id ?? ""] && <img src={thumbs[o.id ?? ""]} alt="" draggable={false} />}</span>
              <span className="dc-look-name">{o.name}</span>
            </button>
          ))}
        </div>

        <fieldset className="dc-adjust" disabled={!color} aria-labelledby="dc-adjust">
          <div className="dc-adjust-head">
            <h2 className="dk-eyebrow" id="dc-adjust">
              Ajustes
            </h2>
            {!color ? (
              <span>Elige un Look primero</span>
            ) : (
              !isLookDefault(color) && (
                <button type="button" className="dk-link" onClick={() => onColor(settingsFromLook(color.lookId))}>
                  Volver al Look original
                </button>
              )
            )}
          </div>
          {slider("Intensidad", "intensity", " %")}
          {slider("Brillo", "orton")}
          {slider("Halación", "halation")}
          <div className="dc-grain">
            <span id="dc-grain">Grano</span>
            <div className="dc-seg" role="group" aria-labelledby="dc-grain">
              {GRAIN_OPTIONS.map((g) => (
                <button key={g.id} type="button" aria-pressed={adjust.grain === g.id} onClick={() => patch({ grain: g.id })}>
                  {g.name}
                </button>
              ))}
            </div>
          </div>
        </fieldset>
        <p className="dc-foot">
          Tus fotos no salen de este dispositivo ·{" "}
          <a className="dk-link" href="/privacidad.html">
            Privacidad
          </a>
        </p>
      </aside>
    </div>
  );
}
