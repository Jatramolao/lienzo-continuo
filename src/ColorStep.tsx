// Paso 1: Color. La foto en grande, los Looks y los ajustes, como en la app de presets.
// Los ajustes valen para todas las fotos del carrusel; la foto grande es solo la que se mira.
import { useEffect, useRef, useState } from "react";
import { LOOKS } from "./color/looks.ts";
import { GRAIN_OPTIONS, isLookDefault, settingsFromLook, type ColorSettings } from "./color/settings.ts";
import { getImage } from "./images.ts";
import { LookPicker, Slider } from "./ui.tsx";

/** Dibuja un bitmap ajustado al ancho de su contenedor (o a `maxHeight`). */
export function BitmapView({ bitmap, className, maxHeight }: { bitmap: ImageBitmap | null; className?: string; maxHeight?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !bitmap) return;
    if (c.width !== bitmap.width || c.height !== bitmap.height) {
      c.width = bitmap.width;
      c.height = bitmap.height;
    }
    c.getContext("2d")?.drawImage(bitmap, 0, 0);
  });
  return <canvas ref={ref} className={className} style={maxHeight ? { maxHeight } : undefined} />;
}

export function ColorStep({
  photoIds,
  activeId,
  onActive,
  color,
  onColor,
  gradedKey,
  thumbs,
  grading,
  onAddPhotos,
  isDemo = false,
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
  /** La foto que se ve es la de ejemplo: se ofrece subir las propias. */
  isDemo?: boolean;
}) {
  const [holding, setHolding] = useState(false);
  const [hintSeen, setHintSeen] = useState(() => {
    try {
      return localStorage.getItem("lienzo:hint-original") === "1";
    } catch {
      return false;
    }
  });
  const entry = activeId ? getImage(activeId) : undefined;
  const ready = !!(entry && color && entry.graded?.key === gradedKey);
  // Mientras se calcula el ajuste nuevo se sigue viendo la última copia con color, no la original.
  const shown = entry ? (color && entry.graded && !holding ? entry.graded.bitmap : entry.preview) : null;
  const patch = (p: Partial<ColorSettings>) => color && onColor({ ...color, ...p });

  const startHold = () => {
    setHolding(true);
    if (!hintSeen) {
      setHintSeen(true);
      try {
        localStorage.setItem("lienzo:hint-original", "1");
      } catch {
        /* sin almacenamiento la pista vuelve a salir */
      }
    }
  };

  return (
    <>
      <main className="work color-work">
        {entry ? (
          <>
            <div
              className="color-stage"
              onPointerDown={startHold}
              onPointerUp={() => setHolding(false)}
              onPointerLeave={() => setHolding(false)}
              onPointerCancel={() => setHolding(false)}
              onContextMenu={(e) => e.preventDefault()}
            >
              <BitmapView bitmap={shown} className="color-photo" />
              {holding && <span className="color-badge">Original</span>}
              {color && !ready && !holding && <span className="color-badge">Aplicando color…</span>}
            </div>
            {isDemo && (
              <div className="demo-row">
                <p className="context-hint">Foto de ejemplo: prueba los Looks y después sube las tuyas.</p>
                <button type="button" className="btn btn-primary" onClick={onAddPhotos}>
                  Subir mis fotos
                </button>
              </div>
            )}
            {color && !hintSeen && <p className="context-hint">Mantén presionada la foto para ver el original.</p>}
            <div className="photo-strip" role="group" aria-label="Fotos del carrusel">
              {photoIds.map((id, i) => {
                const e = getImage(id);
                const bmp = e ? (color && e.graded ? e.graded.bitmap : e.preview) : null;
                return (
                  <button
                    key={id}
                    type="button"
                    className="photo-chip"
                    aria-pressed={id === activeId}
                    aria-label={`Ver foto ${i + 1}`}
                    onClick={() => onActive(id)}
                  >
                    <BitmapView bitmap={bmp} className="photo-chip-img" />
                  </button>
                );
              })}
              <button type="button" className="photo-chip photo-add" onClick={onAddPhotos} aria-label="Añadir fotos">
                +
              </button>
            </div>
          </>
        ) : (
          <div className="color-empty">
            <p className="color-empty-title">Empieza por tus fotos</p>
            <p className="context-hint">Elige un Look de color para todas y después arma el carrusel.</p>
            <button type="button" className="btn btn-primary" onClick={onAddPhotos}>
              Subir fotos
            </button>
          </div>
        )}
      </main>

      <aside className="side">
        <section className="group" aria-labelledby="g-look">
          <h2 className="eyebrow" id="g-look">
            Look
          </h2>
          <LookPicker
            looks={LOOKS}
            value={color?.lookId ?? null}
            thumbs={thumbs}
            onChange={(id) => onColor(id ? settingsFromLook(id as ColorSettings["lookId"]) : null)}
          />
          {grading && <p className="context-hint">Aplicando color a las fotos…</p>}
        </section>
        {color && (
          <section className="group" aria-labelledby="g-adjust">
            <h2 className="eyebrow" id="g-adjust">
              Ajustes
            </h2>
            <Slider label="Intensidad" min={0} max={100} value={color.intensity} format={(v) => `${v} %`} onChange={(v) => patch({ intensity: v })} />
            <Slider label="Brillo" min={0} max={100} value={color.orton} format={(v) => `${v}`} onChange={(v) => patch({ orton: v })} />
            <Slider label="Halación" min={0} max={100} value={color.halation} format={(v) => `${v}`} onChange={(v) => patch({ halation: v })} />
            <div className="row">
              <span className="row-label">Grano</span>
              <div className="segmented segmented-text" role="group" aria-label="Grano">
                {GRAIN_OPTIONS.map((g) => (
                  <button key={g.id} type="button" className="segment" aria-pressed={color.grain === g.id} onClick={() => patch({ grain: g.id })}>
                    {g.name}
                  </button>
                ))}
              </div>
            </div>
            {!isLookDefault(color) && (
              <button type="button" className="btn btn-quiet" onClick={() => onColor(settingsFromLook(color.lookId))}>
                Volver al Look original
              </button>
            )}
          </section>
        )}
        <p className="privacy">Las fotos no salen de este dispositivo: todo se procesa en tu navegador.</p>
      </aside>
    </>
  );
}
