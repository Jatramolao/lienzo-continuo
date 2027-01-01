// Panel de la derecha: uno solo, que cambia según lo elegido. Sin nada elegido muestra el carrusel
// (plantilla, formato, créditos); con una foto, solo lo que se puede hacer con ella.
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MAX_CELL_ZOOM, PRESETS, layerBounds, type Layer, type Photo, type PresetId } from "../geometry.ts";
import { TEMPLATES, templateCells } from "../templates.ts";
import { CREDIT_FIELDS, type Credits } from "../credits.ts";
import type { Slot } from "../arrange.ts";
import { PhotoThumb } from "../PhotoThumb.tsx";
import { KEY_DELETE, KEY_MOD } from "./types.ts";
import { FormatPicker, Slider, TemplateThumb } from "../ui.tsx";

type Tab = "template" | "format" | "credits";
const TABS: { id: Tab; name: string }[] = [
  { id: "template", name: "Plantilla" },
  { id: "format", name: "Formato" },
  { id: "credits", name: "Créditos" },
];

const list = (n: number[]) => (n.length < 2 ? `${n[0]}` : `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`);
/** "Diapositivas 1 y 2 · cruza el corte" */
export function slidesLabel(slides: number[]): string {
  if (!slides.length) return "Fuera de las diapositivas";
  return slides.length === 1 ? `Diapositiva ${slides[0]! + 1}` : `Diapositivas ${list(slides.map((s) => s + 1))} · cruza el corte`;
}

export interface CarouselSettings {
  preset: PresetId;
  onPreset: (p: PresetId) => void;
  slideCount: number;
  templateId: string;
  onTemplate: (id: string) => void;
  gap: number;
  onGap: (v: number) => void;
  radius: number;
  onRadius: (v: number) => void;
  credits: Credits;
  onCredits: (c: Credits) => void;
}

function Templates({ preset, slideCount, templateId, onTemplate }: CarouselSettings) {
  const { width, height } = PRESETS[preset];
  const options = [
    { id: "", name: "Libre", description: "Sin espacios: mueve, escala y gira cada foto.", template: undefined, count: 0 },
    ...TEMPLATES.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      template: t,
      count: templateCells(t, { slideWidth: width, slideHeight: height, slideCount }, 0).length,
    })),
  ];
  return (
    <div className="pn-templates" role="group" aria-label="Plantilla">
      {options.map((o) => (
        <button key={o.id || "free"} type="button" className="template pn-template" aria-pressed={templateId === o.id} title={o.description} onClick={() => onTemplate(o.id)}>
          <TemplateThumb template={o.template} preset={preset} slideCount={slideCount} />
          <span className="pn-template-name">{o.name}</span>
          <span className="pn-template-count">{o.template ? `${o.count} ${o.count === 1 ? "foto" : "fotos"}` : "sin espacios"}</span>
        </button>
      ))}
    </div>
  );
}

function Format({ preset, onPreset, templateId, gap, onGap, radius, onRadius }: CarouselSettings) {
  return (
    <div className="pn-stack">
      <h3 className="dk-eyebrow">Proporción</h3>
      <FormatPicker value={preset} onChange={onPreset} />
      <p className="dk-note">
        Cada diapositiva sale a {PRESETS[preset].width}×{PRESETS[preset].height} px.
      </p>
      <h3 className="dk-eyebrow pn-gap">Entre fotos</h3>
      {templateId ? (
        <>
          <Slider label="Espacio" min={0} max={80} value={gap} format={(v) => `${v} px`} onChange={onGap} />
          <Slider label="Esquinas" min={0} max={120} value={radius} format={(v) => `${v} px`} onChange={onRadius} />
        </>
      ) : (
        <p className="dk-note">El espacio y las esquinas se ajustan en las plantillas con espacios.</p>
      )}
    </div>
  );
}

function CreditsForm({ credits, onCredits }: CarouselSettings) {
  return (
    <div className="pn-stack">
      <p className="dk-note">Salen en la última diapositiva. Deja vacío lo que no uses.</p>
      {CREDIT_FIELDS.map((f) => (
        <label key={f.key} className="pn-field">
          <span>{f.label}</span>
          <input
            type="text"
            value={credits[f.key]}
            placeholder={f.placeholder}
            maxLength={80}
            autoComplete="off"
            onChange={(e) => onCredits({ ...credits, [f.key]: e.target.value })}
          />
        </label>
      ))}
      <div className="pn-row">
        <span>Texto</span>
        <div className="segmented segmented-text segmented-2" role="group" aria-label="Color del texto">
          {(["light", "dark"] as const).map((tone) => (
            <button key={tone} type="button" className="segment" aria-pressed={credits.tone === tone} onClick={() => onCredits({ ...credits, tone })}>
              {tone === "light" ? "Claro" : "Oscuro"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function General(props: CarouselSettings) {
  const [tab, setTab] = useState<Tab>("template");
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: KeyboardEvent) => {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + dir + TABS.length) % TABS.length]!.id;
    setTab(next);
    refs.current[next]?.focus();
  };
  return (
    <>
      <div className="pn-tabs" role="tablist" aria-label="Carrusel" onKeyDown={onKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => void (refs.current[t.id] = el)}
            type="button"
            role="tab"
            id={`pn-tab-${t.id}`}
            aria-controls="pn-body"
            aria-selected={tab === t.id}
            tabIndex={tab === t.id ? 0 : -1}
            className="pn-tab"
            onClick={() => setTab(t.id)}
          >
            {t.name}
          </button>
        ))}
      </div>
      <div key={tab} id="pn-body" role="tabpanel" aria-labelledby={`pn-tab-${tab}`} className="pn-body dk-scroll">
        {tab === "template" ? <Templates {...props} /> : tab === "format" ? <Format {...props} /> : <CreditsForm {...props} />}
      </div>
      <p className="pn-foot">
        Tus fotos no salen de este dispositivo ·{" "}
        <a className="dk-link" href="/privacidad.html">
          Privacidad
        </a>
      </p>
    </>
  );
}

function Action({ children, keys, danger, onClick, disabled }: { children: ReactNode; keys?: string; danger?: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={`pn-action${danger ? " is-danger" : ""}`} onClick={onClick} disabled={disabled}>
      <span>{children}</span>
      {keys && <kbd className="dk-kbd">{keys}</kbd>}
    </button>
  );
}

export interface PhotoActions {
  /** Con una foto elegida: la foto, dónde está y qué se puede hacer. */
  slot: Slot;
  photo?: Photo;
  layer?: Layer;
  /** La foto espera destino: el panel lo explica y ofrece las otras salidas. */
  placing: boolean;
  spare: boolean;
  title: string;
  slides: number[];
  hasCells: boolean;
  colored: boolean;
  colorName: string;
  layerPos?: { index: number; count: number };
  onPatchPhoto: (patch: Partial<Photo>) => void;
  onPatchLayer: (patch: Partial<Layer>) => void;
  onReplace: () => void;
  onPlace: () => void;
  onLoosen: () => void;
  onOrder: (dir: 1 | -1) => void;
  onRemove: () => void;
  onClose: () => void;
}

/** Gira la foto de vuelta a 0° sin moverla de su centro. */
function straighten(l: Layer): Partial<Layer> {
  const b = layerBounds(l);
  return { rotation: 0, x: b.x + b.width / 2 - (l.naturalWidth * l.scale) / 2, y: b.y + b.height / 2 - (l.naturalHeight * l.scale) / 2 };
}

function PhotoPanel(a: PhotoActions) {
  const { photo, layer } = a;
  const imageId = photo?.imageId ?? layer?.imageId;
  const framed = photo && (photo.zoom !== 1 || photo.focusX !== 0.5 || photo.focusY !== 0.5);
  return (
    <div className="pn-body dk-scroll">
      <button type="button" className="pn-back" onClick={a.onClose}>
        <span>‹ {a.placing ? "Cancelar" : "Volver al panel"}</span>
        <kbd className="dk-kbd">Esc</kbd>
      </button>
      <div className="pn-photo">
        {imageId && <PhotoThumb imageId={imageId} colored={a.colored} className="pn-photo-img" side={320} />}
        <div>
          <h2>{a.title}</h2>
          <p className="dk-note">{a.spare ? "No sale en el carrusel" : slidesLabel(a.slides)}</p>
          <p className="dk-note">{a.colorName}</p>
        </div>
      </div>

      {a.placing ? (
        <p className="pn-tip">
          {a.hasCells ? "Haz clic en el espacio donde va, en el lienzo o en la bandeja. Si ya hay una foto, se intercambian." : "En la plantilla Libre las fotos van sueltas sobre el lienzo."}
        </p>
      ) : photo ? (
        <div className="pn-stack">
          <h3 className="dk-eyebrow">Encuadre</h3>
          <Slider
            label="Zoom"
            min={1}
            max={MAX_CELL_ZOOM}
            step={0.01}
            value={photo.zoom}
            format={(v) => `${v.toFixed(2).replace(".", ",")}×`}
            onChange={(zoom) => a.onPatchPhoto({ zoom })}
          />
          <p className="dk-note">Arrastra la foto para encuadrarla. Pellizca sobre ella, o usa {KEY_MOD} y la rueda, para acercar.</p>
          <button type="button" className="dk-btn" disabled={!framed} onClick={() => a.onPatchPhoto({ zoom: 1, focusX: 0.5, focusY: 0.5 })}>
            Volver al encuadre inicial
          </button>
        </div>
      ) : layer ? (
        <div className="pn-stack">
          <p className="dk-note">Arrastra para moverla. Las esquinas la escalan y el punto de arriba la gira.</p>
          <button type="button" className="dk-btn" disabled={!layer.rotation} onClick={() => a.onPatchLayer(straighten(layer))}>
            Enderezar
          </button>
        </div>
      ) : null}

      <div className="pn-actions" role="group" aria-label="Acciones">
        {photo && !a.placing && <Action onClick={a.onReplace}>Cambiar por otra foto</Action>}
        {a.hasCells && !a.placing && (
          <Action keys="M" onClick={a.onPlace}>
            {layer ? "Poner en un espacio" : "Mover a otro espacio"}
          </Action>
        )}
        {photo && <Action onClick={a.onLoosen}>Dejar suelta sobre el lienzo</Action>}
        {layer && a.layerPos && a.layerPos.count > 1 && !a.placing && (
          <>
            <Action keys="]" disabled={a.layerPos.index === a.layerPos.count - 1} onClick={() => a.onOrder(1)}>
              Traer adelante
            </Action>
            <Action keys="[" disabled={a.layerPos.index === 0} onClick={() => a.onOrder(-1)}>
              Enviar atrás
            </Action>
          </>
        )}
        <Action keys={KEY_DELETE} danger onClick={a.onRemove}>
          Quitar del carrusel
        </Action>
      </div>
    </div>
  );
}

export function Panel({ settings, photo }: { settings: CarouselSettings; photo: PhotoActions | null }) {
  return (
    <aside className="pn" aria-label={photo ? photo.title : "Carrusel"}>
      {photo ? <PhotoPanel {...photo} /> : null}
      {/* Sigue montado: al volver, el panel está en la pestaña y a la altura donde quedó. */}
      <div className="pn-general" hidden={!!photo}>
        <General {...settings} />
      </div>
    </aside>
  );
}
