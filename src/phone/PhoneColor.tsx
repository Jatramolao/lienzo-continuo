// Paso 1 en el teléfono (V2 de Figma): foto de borde a borde, herramientas en una barra abajo y
// "Siguiente" arriba a la derecha. Mismas funciones que el paso Color de escritorio.
import { useRef, useState, type ReactNode } from "react";
import { LOOKS } from "../color/looks.ts";
import { GRAIN_OPTIONS, isLookDefault, settingsFromLook, type ColorSettings } from "../color/settings.ts";
import { BitmapView } from "../BitmapView.tsx";
import { getImage } from "../images.ts";
import { Wordmark } from "../ui.tsx";
import { IconAdjust, IconLooks, IconPhotos, IconPlus } from "./icons.tsx";
import { DialSlider, RollingNumber } from "./motion.tsx";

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
/** Distancia horizontal que cuenta como deslizar a otra foto. */
const SWIPE_PX = 48;
const HINT_KEY = "lienzo:hint-original";

export function TopBar({
  left,
  title,
  sub,
  action,
}: {
  left?: ReactNode;
  title: string;
  sub: string;
  action: ReactNode;
}) {
  return (
    <header className="ph-top">
      <div className="ph-top-side">{left}</div>
      <div className="ph-title">
        <span className="ph-title-main">{title}</span>
        <span className="ph-title-sub">{sub}</span>
      </div>
      <div className="ph-top-side ph-top-end">{action}</div>
    </header>
  );
}

export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; name: string; icon: ReactNode; danger?: boolean; disabled?: boolean }[];
  value: T | null;
  onChange: (id: T) => void;
}) {
  const active = value === null ? -1 : tabs.findIndex((t) => t.id === value);
  return (
    <nav className="ph-tabs">
      {active >= 0 && (
        <span
          className="ph-tabs-mark"
          aria-hidden="true"
          style={{ width: `calc((100% - 8px) / ${tabs.length})`, transform: `translateX(${active * 100}%)` }}
        />
      )}
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`ph-tab${t.danger ? " is-danger" : ""}`}
          aria-current={value === t.id ? "page" : undefined}
          disabled={t.disabled}
          onClick={() => onChange(t.id)}
        >
          {t.icon}
          <span>{t.name}</span>
        </button>
      ))}
    </nav>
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
  grading,
  message,
  onAddPhotos,
  onNext,
}: {
  photoIds: string[];
  activeId: string | undefined;
  onActive: (id: string) => void;
  color: ColorSettings | null;
  onColor: (c: ColorSettings | null) => void;
  gradedKey: string | null;
  thumbs: Record<string, string>;
  grading: boolean;
  message: string;
  onAddPhotos: () => void;
  onNext: () => void;
}) {
  const [tab, setTab] = useState<Tab>("looks");
  const [knob, setKnob] = useState<Knob>("intensity");
  const [holding, setHolding] = useState(false);
  const [hintSeen, setHintSeen] = useState(() => {
    try {
      return localStorage.getItem(HINT_KEY) === "1";
    } catch {
      return false;
    }
  });
  const gesture = useRef<{ x: number; y: number; timer: number; swiped: boolean } | null>(null);

  const index = activeId ? photoIds.indexOf(activeId) : -1;
  const entry = activeId ? getImage(activeId) : undefined;
  const ready = !!(entry && color && entry.graded?.key === gradedKey);
  // Mientras se calcula el ajuste nuevo se sigue viendo la última copia con color, no la original.
  const shown = entry ? (color && entry.graded && !holding ? entry.graded.bitmap : entry.preview) : null;
  const patch = (p: Partial<ColorSettings>) => color && onColor({ ...color, ...p });

  const go = (dir: 1 | -1) => {
    const next = photoIds[index + dir];
    if (next) onActive(next);
  };
  const markHint = () => {
    if (hintSeen) return;
    setHintSeen(true);
    try {
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      /* sin almacenamiento la pista vuelve a salir */
    }
  };
  const endGesture = (x: number | null) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    clearTimeout(g.timer);
    setHolding(false);
    if (x !== null && !g.swiped) {
      const dx = x - g.x;
      if (Math.abs(dx) >= SWIPE_PX) go(dx < 0 ? 1 : -1);
    }
  };

  const pickLook = (id: string | null) => {
    if ((color?.lookId ?? null) === id) {
      // Tocar de nuevo el Look elegido lleva a sus ajustes.
      if (id) setTab("adjust");
      return;
    }
    onColor(id ? settingsFromLook(id as ColorSettings["lookId"]) : null);
  };

  const knobValue = color && knob !== "grain" ? color[knob] : 0;
  const lookName = color ? LOOKS.find((l) => l.id === color.lookId)?.name : "Original";

  return (
    <div className="phone">
      <TopBar
        title="Color"
        sub="Paso 1 de 2"
        action={
          <button type="button" className="ph-cta" disabled={!photoIds.length} onClick={onNext}>
            Siguiente
          </button>
        }
      />

      {entry ? (
        <div
          className="ph-photo"
          onPointerDown={(e) => {
            const x = e.clientX;
            const timer = window.setTimeout(() => {
              setHolding(true);
              markHint();
            }, HOLD_MS);
            gesture.current = { x, y: e.clientY, timer, swiped: false };
          }}
          onPointerMove={(e) => {
            const g = gesture.current;
            if (!g || g.swiped) return;
            const dx = e.clientX - g.x;
            if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(e.clientY - g.y)) {
              g.swiped = true;
              clearTimeout(g.timer);
              setHolding(false);
              go(dx < 0 ? 1 : -1);
            }
          }}
          onPointerUp={(e) => endGesture(e.clientX)}
          onPointerCancel={() => endGesture(null)}
          onPointerLeave={() => endGesture(null)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <BitmapView bitmap={shown} className="ph-photo-img" />
          {photoIds.length > 1 && (
            <span className="ph-count">
              {index + 1} / {photoIds.length}
            </span>
          )}
          {holding && <span className="ph-badge">Original</span>}
          {!hintSeen && !holding && (
            <span className="ph-hint">
              Mantén presionado: original{photoIds.length > 1 ? " · Desliza: otra foto" : ""}
            </span>
          )}
        </div>
      ) : (
        <div className="ph-photo ph-empty">
          <div className="ph-brand">
            <Wordmark />
          </div>
          <p className="ph-empty-title">Empieza por tus fotos</p>
          <p className="ph-note">Elige un Look de color para todas y después arma el carrusel.</p>
          <button type="button" className="ph-cta ph-cta-big" onClick={onAddPhotos}>
            Subir fotos
          </button>
          <a className="ph-note privacy-link" href="/privacidad.html">Tus fotos no salen de tu teléfono · Privacidad</a>
        </div>
      )}

      <section className="ph-panel">
          {(tab === "looks" || !entry) && (
            <>
              <div className="ph-strip" role="group" aria-label="Look de color">
                {[{ id: "", name: "Original" }, ...LOOKS].map((o) => (
                  <button
                    key={o.id || "original"}
                    type="button"
                    className="ph-look"
                    aria-pressed={(color?.lookId ?? "") === o.id}
                    onClick={() => pickLook(o.id || null)}
                  >
                    <span className="ph-look-media">{thumbs[o.id] && <img src={thumbs[o.id]} alt="" />}</span>
                    <span className="ph-look-name">{o.name}</span>
                  </button>
                ))}
              </div>
              <p className="ph-note">
                {!entry
                  ? "Así se ven los Looks · sube tus fotos para aplicarlos"
                  : grading
                    ? "Aplicando color a las fotos…"
                    : "Un Look para todas las fotos · tócalo de nuevo para ajustar"}
              </p>
            </>
          )}

          {entry && tab === "adjust" &&
            (color ? (
              <>
                <div className="ph-chips" role="group" aria-label="Qué ajustar">
                  {KNOBS.map((k) => (
                    <button key={k.id} type="button" className="ph-chip" aria-pressed={knob === k.id} onClick={() => setKnob(k.id)}>
                      {k.name}
                    </button>
                  ))}
                </div>
                {knob === "grain" ? (
                  <div className="ph-chips ph-chips-center" role="group" aria-label="Grano">
                    {GRAIN_OPTIONS.map((g) => (
                      <button key={g.id} type="button" className="ph-chip" aria-pressed={color.grain === g.id} onClick={() => patch({ grain: g.id })}>
                        {g.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="ph-big-slider">
                    <RollingNumber value={knobValue} className="ph-big-value" />
                    <DialSlider
                      value={knobValue}
                      label={KNOBS.find((k) => k.id === knob)?.name ?? ""}
                      onChange={(v) => patch({ [knob]: v })}
                    />
                  </div>
                )}
                <p className="ph-note">
                  {lookName}
                  {!isLookDefault(color) && (
                    <>
                      {" · "}
                      <button type="button" className="ph-link" onClick={() => onColor(settingsFromLook(color.lookId))}>
                        Volver al Look original
                      </button>
                    </>
                  )}
                </p>
              </>
            ) : (
              <p className="ph-note ph-note-pad">Elige un Look para ajustarlo.</p>
            ))}

          {entry && tab === "photos" && (
            <>
              <div className="ph-strip" role="group" aria-label="Fotos del carrusel">
                {photoIds.map((id, i) => {
                  const e = getImage(id);
                  const bmp = e ? (color && e.graded ? e.graded.bitmap : e.preview) : null;
                  return (
                    <button key={id} type="button" className="ph-thumb" aria-pressed={id === activeId} aria-label={`Ver foto ${i + 1}`} onClick={() => onActive(id)}>
                      <BitmapView bitmap={bmp} className="ph-thumb-img" />
                    </button>
                  );
                })}
                <button type="button" className="ph-thumb ph-thumb-add" onClick={onAddPhotos} aria-label="Añadir fotos">
                  <IconPlus />
                </button>
              </div>
              <p className="ph-note">
                {photoIds.length} {photoIds.length === 1 ? "foto" : "fotos"} · el Look se aplica a todas
              </p>
            </>
          )}
          {message && (
            <p className="ph-status" role="status">
              {message}
            </p>
          )}
      </section>

      <TabBar
        tabs={[
          { id: "looks", name: "Looks", icon: <IconLooks /> },
          { id: "adjust", name: "Ajustes", icon: <IconAdjust />, disabled: !entry },
          { id: "photos", name: "Fotos", icon: <IconPhotos /> },
        ]}
        value={entry ? tab : "looks"}
        onChange={(t) => (entry ? setTab(t) : t === "photos" ? onAddPhotos() : undefined)}
      />
    </div>
  );
}
