// Paso 1 en el teléfono: la foto lo más grande posible, el panel con Looks, ajustes o fotos y las
// pestañas abajo. Mismas funciones que el paso Color de escritorio.
import { useEffect, useRef, useState } from "react";
import { LOOKS } from "../color/looks.ts";
import { GRAIN_OPTIONS, isLookDefault, settingsFromLook, type ColorSettings } from "../color/settings.ts";
import { BitmapView } from "../BitmapView.tsx";
import { PhotoThumb } from "../PhotoThumb.tsx";
import { getImage } from "../images.ts";
import { Wordmark } from "../ui.tsx";
import { IconAdjust, IconLooks, IconPhotos } from "./icons.tsx";
import { DialSlider, RollingNumber } from "./motion.tsx";
import { Panel, TabBar, Toast, TopBar, usePanelOpen, type Notice } from "./parts.tsx";

type Tab = "looks" | "adjust" | "photos";
type Knob = "intensity" | "orton" | "halation" | "grain";
const KNOBS: { id: Knob; name: string }[] = [
  { id: "intensity", name: "Intensidad" },
  { id: "orton", name: "Brillo" },
  { id: "halation", name: "Halación" },
  { id: "grain", name: "Grano" },
];

/** Cuánto hay que mantener el dedo para ver el original (antes de eso, puede ser un deslizamiento). */
const HOLD_MS = 160;
/** Si el dedo se movió más que esto ya no está comparando. */
const HOLD_SLOP = 12;
/** Distancia horizontal que cuenta como deslizar a otra foto. */
const SWIPE_PX = 48;
/** La pista se va sola: quien ya sabe no tiene por qué verla encima de la foto. */
const HINT_MS = 5000;
const MAX_PEEK = 5;
const HINT_KEY = "lienzo:hint-original";

/**
 * La foto: mantener presionado muestra el original, deslizar pasa a otra y separar dos dedos la
 * acerca mientras no se suelten, para revisar el grano o la piel.
 */
function PhotoView({ id, bitmap, enter, comparable, onHold, onSwipe }: { id: string; bitmap: ImageBitmap; enter: 1 | -1 | 0; comparable: boolean; onHold: (on: boolean) => void; onSwipe: (dir: 1 | -1) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ x: number; y: number; timer: number; used: boolean; pinch?: { dist: number; x: number; y: number } } | null>(null);
  useEffect(() => () => clearTimeout(gesture.current?.timer), []);

  const two = () => {
    const [a, b] = [...fingers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
    const r = ref.current!.parentElement!.getBoundingClientRect();
    return { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
  };
  const end = (id: number) => {
    fingers.current.delete(id);
    const g = gesture.current;
    if (!g) return;
    clearTimeout(g.timer);
    onHold(false);
    if (g.pinch && ref.current) {
      ref.current.classList.remove("is-peeking");
      ref.current.style.transform = "";
      g.pinch = undefined;
    }
    if (!fingers.current.size) gesture.current = null;
  };

  return (
    <div
      className="ph-photo"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.current.size === 1) {
          const timer = window.setTimeout(() => comparable && onHold(true), HOLD_MS);
          gesture.current = { x: e.clientX, y: e.clientY, timer, used: false };
        } else if (fingers.current.size === 2 && gesture.current) {
          // Con dos dedos no se compara ni se cambia de foto: solo se acerca.
          clearTimeout(gesture.current.timer);
          onHold(false);
          gesture.current.used = true;
          gesture.current.pinch = two();
        }
      }}
      onPointerMove={(e) => {
        const g = gesture.current;
        if (!g || !fingers.current.has(e.pointerId)) return;
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (g.pinch) {
          if (fingers.current.size !== 2 || !ref.current) return;
          const now = two();
          const k = Math.min(MAX_PEEK, Math.max(1, now.dist / g.pinch.dist));
          ref.current.classList.add("is-peeking");
          ref.current.style.transform = `translate(${now.x - g.pinch.x * k}px, ${now.y - g.pinch.y * k}px) scale(${k})`;
          return;
        }
        if (g.used) return;
        const dx = e.clientX - g.x;
        const dy = e.clientY - g.y;
        if (Math.hypot(dx, dy) > HOLD_SLOP) clearTimeout(g.timer);
        if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
          g.used = true;
          onHold(false);
          onSwipe(dx < 0 ? 1 : -1);
        }
      }}
      onPointerUp={(e) => end(e.pointerId)}
      onPointerCancel={(e) => end(e.pointerId)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={ref} className="ph-photo-move">
        <BitmapView key={id} bitmap={bitmap} className={`ph-photo-img${enter ? (enter > 0 ? " from-right" : " from-left") : ""}`} />
      </div>
    </div>
  );
}

export function PhoneColor({
  photoIds,
  activeId,
  onActive,
  color,
  onColor,
  gradedKey,
  thumbs,
  importing,
  notice,
  onAddPhotos,
  onRemovePhoto,
  onNext,
}: {
  photoIds: string[];
  activeId: string | undefined;
  onActive: (id: string) => void;
  color: ColorSettings | null;
  onColor: (c: ColorSettings | null) => void;
  gradedKey: string | null;
  thumbs: Record<string, string>;
  importing: boolean;
  notice: Notice | null;
  onAddPhotos: () => void;
  onRemovePhoto: (id: string) => void;
  onNext: () => void;
}) {
  const [tab, setTab] = useState<Tab>("looks");
  const [open, setOpen] = usePanelOpen();
  const [knob, setKnob] = useState<Knob>("intensity");
  const [holding, setHolding] = useState(false);
  const [enter, setEnter] = useState<1 | -1 | 0>(0);
  const [hint, setHint] = useState(() => {
    try {
      return localStorage.getItem(HINT_KEY) !== "1";
    } catch {
      return true;
    }
  });

  const index = activeId ? photoIds.indexOf(activeId) : -1;
  const entry = activeId ? getImage(activeId) : undefined;
  const ready = !color || entry?.graded?.key === gradedKey;
  const comparable = color !== null && entry?.graded !== undefined;
  const original = holding && comparable;
  // Mientras se calcula el ajuste nuevo se sigue viendo la última copia con color, no la original.
  const shown = entry ? (color && entry.graded && !original ? entry.graded.bitmap : entry.preview) : null;
  const patch = (p: Partial<ColorSettings>) => color && onColor({ ...color, ...p });

  useEffect(() => {
    if (!hint || !comparable) return;
    const timer = setTimeout(() => setHint(false), HINT_MS);
    return () => clearTimeout(timer);
  }, [hint, comparable]);
  const onHold = (on: boolean) => {
    setHolding(on);
    if (!on || !hint) return;
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      /* sin almacenamiento la pista vuelve a salir */
    }
  };

  const go = (dir: 1 | -1) => {
    const next = photoIds[index + dir];
    if (!next) return;
    setEnter(dir);
    onActive(next);
  };
  const openTab = (t: Tab) => {
    // Tocar la pestaña abierta la pliega, como en otros editores de fotos.
    setOpen(t === tab ? !open : true);
    setTab(t);
  };
  const pickLook = (id: string | null) => {
    if ((color?.lookId ?? null) === id) {
      // Tocar de nuevo el Look elegido lleva a sus ajustes.
      if (id && entry) setTab("adjust");
      return;
    }
    onColor(id ? settingsFromLook(id as ColorSettings["lookId"]) : null);
  };

  const looks = (
    <div className="ph-strip ph-looks" role="group" aria-label="Look de color">
      {[{ id: "", name: "Original" }, ...LOOKS].map((o) => (
        <button key={o.id || "original"} type="button" className="ph-look" aria-pressed={(color?.lookId ?? "") === o.id} onClick={() => pickLook(o.id || null)}>
          <span className="ph-look-media">{thumbs[o.id] && <img src={thumbs[o.id]} alt="" draggable={false} />}</span>
          <span className="ph-look-name">{o.name}</span>
        </button>
      ))}
    </div>
  );

  if (!entry || !shown || !activeId)
    return (
      <div className="phone is-empty">
        <main className="ph-welcome">
          <Wordmark />
          <h2 className="ph-welcome-title">Empieza por tus fotos</h2>
          <p>Elige un Look de color para todas y después arma el carrusel.</p>
          <button type="button" className="ph-cta ph-cta-big" disabled={importing} onClick={onAddPhotos}>
            {importing ? "Abriendo fotos…" : "Subir fotos"}
          </button>
          <a className="privacy-link" href="/privacidad.html">
            Tus fotos no salen de tu teléfono · Privacidad
          </a>
          {notice && <Toast {...notice} />}
        </main>
        <section className="ph-panel" aria-label="Looks incluidos">
          {looks}
        </section>
      </div>
    );

  const value = color && knob !== "grain" ? color[knob] : 0;
  const knobName = KNOBS.find((k) => k.id === knob)!.name;
  return (
    <div className="phone">
      <TopBar
        title="Color"
        sub="Paso 1 de 2"
        action={
          <button type="button" className="ph-cta" onClick={onNext}>
            Siguiente
          </button>
        }
      />

      <div className="ph-media">
        <PhotoView id={activeId} bitmap={shown} enter={enter} comparable={comparable} onHold={onHold} onSwipe={go} />
        {photoIds.length > 1 && (
          <span className="ph-count" aria-label={`Foto ${index + 1} de ${photoIds.length}`}>
            {index + 1} / {photoIds.length}
          </span>
        )}
        {(original || !ready) && <span className="ph-badge">{original ? "Original" : "Aplicando color…"}</span>}
        {notice ? <Toast {...notice} /> : hint && comparable && !holding && <span className="ph-hint">Mantén presionada la foto para ver el original</span>}
      </div>

      <Panel open={open} onOpen={setOpen}>
        {tab === "looks" ? (
          looks
        ) : tab === "adjust" ? (
          color ? (
            <>
              <div className="ph-chips" role="group" aria-label="Qué ajustar">
                {KNOBS.map((k) => (
                  <button key={k.id} type="button" className="ph-chip" aria-pressed={knob === k.id} onClick={() => setKnob(k.id)}>
                    {k.name}
                  </button>
                ))}
                {!isLookDefault(color) && (
                  <button type="button" className="ph-chip is-quiet" onClick={() => onColor(settingsFromLook(color.lookId))}>
                    Restablecer
                  </button>
                )}
              </div>
              {knob === "grain" ? (
                <div className="ph-seg" role="group" aria-label="Grano">
                  {GRAIN_OPTIONS.map((g) => (
                    <button key={g.id} type="button" aria-pressed={color.grain === g.id} onClick={() => patch({ grain: g.id })}>
                      {g.name}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="ph-knob">
                  <DialSlider value={value} label={knobName} onChange={(v) => patch({ [knob]: v })} />
                  <span className="ph-knob-value" aria-hidden="true">
                    <RollingNumber value={value} />
                  </span>
                </div>
              )}
            </>
          ) : (
            <p className="ph-note ph-note-pad">Primero elige un Look: aquí se ajustan su intensidad, brillo, halación y grano.</p>
          )
        ) : (
          <>
            <div className="ph-strip" role="group" aria-label="Fotos del carrusel">
              <button type="button" className="ph-thumb ph-thumb-add" onClick={onAddPhotos}>
                <span aria-hidden="true">+</span>
                Añadir
              </button>
              {photoIds.map((id, i) => (
                <button
                  key={id}
                  type="button"
                  className="ph-thumb"
                  aria-pressed={id === activeId}
                  aria-label={`Ver foto ${i + 1}`}
                  onClick={() => {
                    setEnter(0);
                    onActive(id);
                  }}
                >
                  <PhotoThumb imageId={id} colored={color !== null} className="ph-thumb-img" />
                </button>
              ))}
            </div>
            <div className="ph-foot">
              <p className="ph-note">{photoIds.length === 1 ? "1 foto" : `${photoIds.length} fotos, todas con el mismo Look`}</p>
              <button type="button" className="ph-chip is-danger" onClick={() => onRemovePhoto(activeId)}>
                Quitar esta
              </button>
            </div>
          </>
        )}
      </Panel>

      <TabBar<Tab>
        label="Herramientas de color"
        tabs={[
          { id: "looks", name: "Looks", icon: <IconLooks /> },
          { id: "adjust", name: "Ajustes", icon: <IconAdjust /> },
          { id: "photos", name: "Fotos", icon: <IconPhotos /> },
        ]}
        value={tab}
        onChange={openTab}
      />
    </div>
  );
}
