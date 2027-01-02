// Paso 2 en el teléfono. De arriba a abajo: el lienzo, el mapa con el carrusel completo, un panel
// que mide siempre lo mismo y las pestañas. Tocar una foto la edita: la barra de arriba pasa a
// "Listo", el panel a su ajuste y las pestañas a sus acciones.
import { useMemo, useRef, useState } from "react";
import { MAX_CELL_ZOOM, PRESETS, centeredLayer, layerBounds, reshapeLayer, snapTurn, zoomPhoto, type Cell, type Layer, type Photo, type PresetId } from "../geometry.ts";
import { CREDIT_FIELDS, type Credits } from "../credits.ts";
import { canDistribute, placedIndexes, spareIndexes, type Slot } from "../arrange.ts";
import { PhotoBoard, type PhotoBoardProps } from "../PhotoBoard.tsx";
import { PhotoThumb } from "../PhotoThumb.tsx";
import { TEMPLATES, templateCells } from "../templates.ts";
import { CarouselMap, type MapHandle } from "./CarouselMap.tsx";
import { CarouselThumb, type ThumbContent } from "./CarouselThumb.tsx";
import { ExportSheet, type MakeSlides } from "./ExportSheet.tsx";
import { LAYER_RANGE, PhoneCanvas, layerFit, type CanvasHandle } from "./PhoneCanvas.tsx";
import { IconBack, IconBackward, IconFormat, IconForward, IconMove, IconPhotos, IconReplace, IconTemplate, IconText, IconTrash } from "./icons.tsx";
import { DialSlider, RollingNumber } from "./motion.tsx";
import { Panel, TabBar, Toast, TopBar, usePanelOpen, type Notice } from "./parts.tsx";

type Tab = "design" | "photos" | "format" | "text";
type EditAction = "replace" | "move" | "forward" | "backward" | "remove";
type Format = "ratio" | "gap" | "radius";

const MAX_SLIDES = 20;
/** Espacio máximo de la miniatura de una plantilla, y cuántas diapositivas muestra como mucho. */
const THUMB = { width: 112, height: 46, slides: 4, gap: 60 };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Templates({ value, slideCount, onChange, ...content }: Omit<ThumbContent, "cells"> & { value: string; slideCount: number; onChange: (id: string) => void }) {
  const { preset, photos, layers } = content;
  const { width: w, height: h } = PRESETS[preset];
  const n = Math.min(slideCount, THUMB.slides);
  const width = Math.round(w * n * Math.min(THUMB.width / (w * n), THUMB.height / h));
  const options = useMemo(
    () => [
      { id: "", name: "Libre", cells: [] as Cell[] },
      ...TEMPLATES.map((t) => ({ id: t.id, name: t.name, cells: templateCells(t, { slideWidth: w, slideHeight: h, slideCount: n }, THUMB.gap) })),
    ],
    [w, h, n],
  );
  // "Libre" sin fotos sueltas se vería vacía: se muestra una foto cualquiera, girada.
  const first = photos[0];
  const loose: Layer[] = layers.length || !first ? layers : [{ ...centeredLayer("", first.imageId, first.naturalWidth, first.naturalHeight, { width: w * n, height: h * 0.8 }), y: h * 0.14, rotation: -7 }];
  return (
    <div className="ph-strip ph-templates" role="group" aria-label="Plantilla">
      {options.map((o) => (
        <button key={o.id || "free"} type="button" className="ph-template" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          <span className="ph-template-media">
            <CarouselThumb {...content} layers={o.id ? layers : loose} cells={o.cells} radius={0} slideCount={n} width={width} />
          </span>
          <span className="ph-template-name">{o.name}</span>
        </button>
      ))}
    </div>
  );
}

/** Un ajuste numérico: el dial y su valor. */
function Knob({ label, value, unit, onChange, ...range }: { label: string; value: number; unit: string; min: number; max: number; from?: number; onChange: (v: number, byKeys: boolean) => void }) {
  return (
    <div className="ph-knob">
      <DialSlider label={label} value={value} valueText={`${value} ${unit}`} onChange={onChange} {...range} />
      <span className="ph-knob-value" aria-hidden="true">
        <RollingNumber value={value} />
        {unit}
      </span>
    </div>
  );
}

/** Ajustes de una foto suelta: los mismos que dan dos dedos sobre ella. */
function LayerKnobs({ layer, slide, onPatch }: { layer: Layer; slide: { width: number; height: number }; onPatch: (p: Partial<Layer>) => void }) {
  const [knob, setKnob] = useState<"size" | "turn">("size");
  const b = layerBounds(layer);
  const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const fit = layerFit(layer, slide);
  const turn = Math.round(snapTurn(layer.rotation, 0));
  return (
    <>
      <div className="ph-chips" role="group" aria-label="Qué ajustar">
        <button type="button" className="ph-chip" aria-pressed={knob === "size"} onClick={() => setKnob("size")}>
          Tamaño
        </button>
        <button type="button" className="ph-chip" aria-pressed={knob === "turn"} onClick={() => setKnob("turn")}>
          Giro
        </button>
        <p className="ph-note">Con dos dedos la agrandas y la giras</p>
      </div>
      {knob === "size" ? (
        <Knob label="Tamaño" unit="%" min={LAYER_RANGE.min * 100} max={LAYER_RANGE.max * 100} value={Math.round((layer.scale / fit) * 100)} onChange={(v) => onPatch(reshapeLayer(layer, (fit * v) / 100, layer.rotation, center))} />
      ) : (
        <Knob label="Giro" unit="°" min={-180} max={180} from={0} value={turn} onChange={(v, byKeys) => {
          // Con el dedo se pega al ángulo recto; con las flechas no, porque no podría salir de él.
          onPatch(reshapeLayer(layer, layer.scale, byKeys ? v : snapTurn(v, 2), center));
        }} />
      )}
    </>
  );
}

export function PhoneCarousel(props: {
  preset: PresetId;
  onPreset: (p: PresetId) => void;
  slideCount: number;
  onSlideCount: (n: number) => void;
  templateId: string;
  onTemplate: (id: string) => void;
  gap: number;
  onGap: (v: number) => void;
  radius: number;
  onRadius: (v: number) => void;
  cells: Cell[];
  photos: Record<number, Photo>;
  layers: Layer[];
  selection: Slot | null;
  onSelection: (s: Slot | null) => void;
  colorKey: string | null;
  colorName: string;
  grading: boolean;
  credits: Credits;
  onCredits: (c: Credits) => void;
  onPatchPhoto: (index: number, patch: Partial<Photo>) => void;
  onPatchLayer: (id: string, patch: Partial<Layer>) => void;
  onRemove: () => void;
  onMove: (dir: 1 | -1) => void;
  /** Datos y acciones del panel Fotos. */
  board: PhotoBoardProps;
  onBack: () => void;
  exporting: boolean;
  onExporting: (open: boolean) => void;
  makeSlides: MakeSlides;
  canExport: boolean;
  notice: Notice | null;
}) {
  const { preset, slideCount, cells, photos, layers, selection, colorKey, credits, board } = props;
  const [tab, setTab] = useState<Tab>("design");
  const [format, setFormat] = useState<Format>("ratio");
  const [open, setOpen] = usePanelOpen();
  const [current, setCurrent] = useState(0);
  const canvasRef = useRef<CanvasHandle>(null);
  const mapRef = useRef<MapHandle>(null);

  const p = PRESETS[preset];
  const thumbs = { preset, radius: props.radius, photos, layers, colored: colorKey !== null };
  const selPhoto = selection?.kind === "cell" ? photos[selection.index] : undefined;
  const selLayer = selection?.kind === "layer" ? layers.find((l) => l.id === selection.id) : undefined;
  const editing = selection !== null;
  const placed = placedIndexes(photos, cells.length);
  const emptyCells = cells.length - placed.length;
  const spare = spareIndexes(photos, cells.length);
  /** Con un toque se pueden llenar los espacios vacíos, o repartir las fotos en Libre. */
  const fillable = canDistribute({ photos, layers }, cells.length);
  const picked = tab === "photos" ? board.picked : null;

  /** Lleva el lienzo a la diapositiva donde está un espacio. */
  const showCell = (i: number) => {
    const b = cells[i]?.bounds;
    if (b) canvasRef.current?.showSlide(Math.min(slideCount - 1, Math.floor((b.x + b.width / 2) / p.width)));
  };
  const moveAndShow: PhotoBoardProps["onMove"] = (from, to) => {
    board.onMove(from, to);
    showCell(to);
  };
  const openTab = (t: Tab) => {
    board.onPicked(null);
    // Tocar la pestaña abierta la pliega, como en otros editores de fotos.
    setOpen(t === tab ? !open : true);
    setTab(t);
    // Los créditos van en la última: se escribe viéndolos.
    if (t === "text") canvasRef.current?.showSlide(slideCount - 1);
  };
  const openEmpty = (i: number) => {
    // Si hay fotos esperando lugar se ofrecen primero; si no, directo al carrete.
    if (spare.length) props.onSelection({ kind: "cell", index: i });
    else board.onAdd(i);
  };
  const doAction = (a: EditAction) => {
    if (a === "replace") board.onAdd(selection?.kind === "cell" ? selection.index : undefined);
    else if (a === "move") {
      setTab("photos");
      setOpen(true);
      board.onPicked(selection);
      props.onSelection(null);
    } else if (a === "forward") props.onMove(1);
    else if (a === "backward") props.onMove(-1);
    else if (a === "remove") props.onRemove();
  };

  const order = selLayer ? layers.indexOf(selLayer) : -1;
  const title = selPhoto && selection?.kind === "cell" ? `Foto ${placed.indexOf(selection.index) + 1} de ${placed.length}` : selLayer ? "Foto suelta" : "Espacio vacío";
  const framed = selPhoto && (selPhoto.zoom !== 1 || selPhoto.focusX !== 0.5 || selPhoto.focusY !== 0.5);

  const editPanel =
    selPhoto && selection?.kind === "cell" ? (
      <>
        <div className="ph-foot">
          <span className="ph-label">Zoom</span>
          {!framed && <p className="ph-note">Arrastra o pellizca la foto para encuadrarla</p>}
          {framed && (
            <button type="button" className="ph-chip is-quiet ph-end" onClick={() => props.onPatchPhoto(selection.index, { zoom: 1, focusX: 0.5, focusY: 0.5 })}>
              Restablecer
            </button>
          )}
        </div>
        <Knob
          label="Zoom"
          unit="%"
          min={100}
          max={MAX_CELL_ZOOM * 100}
          value={Math.round(selPhoto.zoom * 100)}
          onChange={(v) => {
            const b = cells[selection.index]?.bounds;
            if (b) props.onPatchPhoto(selection.index, zoomPhoto(b, selPhoto, v / 100, { x: b.width / 2, y: b.height / 2 }));
          }}
        />
      </>
    ) : selLayer ? (
      <LayerKnobs key={selLayer.id} layer={selLayer} slide={p} onPatch={(patch) => props.onPatchLayer(selLayer.id, patch)} />
    ) : selection?.kind === "cell" ? (
      <>
        <div className="ph-strip" role="group" aria-label="Fotos sin ubicar">
          <button type="button" className="ph-thumb ph-thumb-add" onClick={() => doAction("replace")}>
            <span aria-hidden="true">+</span>
            Añadir
          </button>
          {spare.map((i, n) => (
            <button key={i} type="button" className="ph-thumb" aria-label={`Foto sin ubicar ${n + 1}`} onClick={() => board.onMove({ kind: "cell", index: i }, selection.index)}>
              <PhotoThumb imageId={photos[i]!.imageId} colored={board.colored} className="ph-thumb-img" />
            </button>
          ))}
        </div>
        <div className="ph-foot">
          <p className="ph-note">Elige la foto para este espacio</p>
        </div>
      </>
    ) : null;

  const tabPanel =
    tab === "design" ? (
      <>
        <Templates {...thumbs} value={props.templateId} slideCount={slideCount} onChange={props.onTemplate} />
        <div className="ph-foot">
          <p className={`ph-note${spare.length || emptyCells ? " ph-note-warn" : ""}`}>
            {spare.length
              ? cells.length
                ? count(spare.length, "foto sin ubicar", "fotos sin ubicar")
                : "En Libre, cada foto va suelta"
              : emptyCells
                ? `${count(emptyCells, "espacio vacío", "espacios vacíos")}${fillable ? "" : ": toca uno para llenarlo"}`
                : "Toca una foto para encuadrarla"}
          </p>
          {fillable ? (
            <button type="button" className="ph-chip" onClick={board.onDistribute}>
              {cells.length ? "Llenar vacíos" : `Repartir ${count(spare.length, "foto", "fotos")}`}
            </button>
          ) : (
            spare.length > 0 && (
              <button type="button" className="ph-chip" onClick={() => openTab("photos")}>
                Ver
              </button>
            )
          )}
        </div>
      </>
    ) : tab === "photos" ? (
      <PhotoBoard {...board} onMove={moveAndShow} onEdit={props.onSelection} />
    ) : tab === "format" ? (
      <>
        <div className="ph-chips" role="group" aria-label="Qué ajustar">
          {(
            [
              ["ratio", "Proporción"],
              ["gap", "Espacio"],
              ["radius", "Esquinas"],
            ] as const
          ).map(([id, name]) => (
            <button key={id} type="button" className="ph-chip" aria-pressed={format === id} onClick={() => setFormat(id)}>
              {name}
            </button>
          ))}
        </div>
        {format === "ratio" ? (
          <div className="ph-seg" role="group" aria-label="Proporción">
            {(Object.entries(PRESETS) as [PresetId, (typeof PRESETS)[PresetId]][]).map(([id, q]) => (
              <button key={id} type="button" aria-pressed={preset === id} onClick={() => props.onPreset(id)}>
                {q.label}
                <span>{q.ratio}</span>
              </button>
            ))}
          </div>
        ) : !cells.length ? (
          <p className="ph-note ph-note-pad">En Libre no hay espacios que separar. Elige una plantilla para usarlo.</p>
        ) : format === "gap" ? (
          <Knob label="Espacio entre fotos" unit="px" min={0} max={80} value={props.gap} onChange={props.onGap} />
        ) : (
          <Knob label="Esquinas redondeadas" unit="px" min={0} max={120} value={props.radius} onChange={props.onRadius} />
        )}
      </>
    ) : (
      <>
        <div className="ph-fields">
          {CREDIT_FIELDS.map((f) => (
            <label key={f.key} className="ph-field">
              <span>{f.label}</span>
              <input
                type="text"
                value={credits[f.key]}
                placeholder={f.placeholder}
                maxLength={80}
                autoComplete="off"
                autoCapitalize="none"
                enterKeyHint="done"
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onChange={(e) => props.onCredits({ ...credits, [f.key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <div className="ph-foot" role="group" aria-label="Color del texto">
          <p className="ph-note">Salen en la última diapositiva</p>
          <button type="button" className="ph-chip" aria-pressed={credits.tone === "light"} onClick={() => props.onCredits({ ...credits, tone: "light" })}>
            Claro
          </button>
          <button type="button" className="ph-chip" aria-pressed={credits.tone === "dark"} onClick={() => props.onCredits({ ...credits, tone: "dark" })}>
            Oscuro
          </button>
        </div>
      </>
    );

  return (
    <div className="phone is-carousel">
      <TopBar
        left={
          !editing && (
            <button type="button" className="ph-sq" aria-label="Volver a Color" onClick={props.onBack}>
              <IconBack />
            </button>
          )
        }
        title={editing ? title : "Carrusel"}
        sub={editing ? (selPhoto || selLayer ? props.colorName : "Sin foto") : `${current + 1} de ${slideCount} · ${p.ratio}`}
        action={
          editing ? (
            <button type="button" className="ph-cta" onClick={() => props.onSelection(null)}>
              Listo
            </button>
          ) : (
            <button type="button" className="ph-cta" disabled={!props.canExport} onClick={() => props.onExporting(true)}>
              Exportar
            </button>
          )
        }
      />

      <div className="ph-media">
        <PhoneCanvas
          ref={canvasRef}
          preset={preset}
          slideCount={slideCount}
          templateId={props.templateId}
          cells={cells}
          radius={props.radius}
          photos={photos}
          layers={layers}
          credits={credits}
          colorKey={colorKey}
          selection={selection}
          onSelection={(s) => {
            // Con el panel plegado no se vería qué hacer con la foto.
            if (s) setOpen(true);
            props.onSelection(s);
          }}
          placing={picked !== null}
          onPlace={(i) => {
            if (i !== null && picked) board.onMove(picked, i);
            board.onPicked(null);
          }}
          onOpenEmpty={openEmpty}
          onPatchPhoto={props.onPatchPhoto}
          onPatchLayer={props.onPatchLayer}
          onCurrent={setCurrent}
          onView={(start, span) => mapRef.current?.setView(start, span)}
        />
        {picked && cells.length > 0 ? <span className="ph-badge">Toca su nuevo lugar</span> : props.grading && <span className="ph-badge">Aplicando color…</span>}
        {props.notice && <Toast {...props.notice} />}
      </div>

      <CarouselMap
        ref={mapRef}
        {...thumbs}
        cells={cells}
        slideCount={slideCount}
        max={MAX_SLIDES}
        current={current}
        onShow={(i) => {
          // Lo que se editaba queda fuera de la vista.
          if (editing) props.onSelection(null);
          canvasRef.current?.showSlide(i);
        }}
        onSlideCount={props.onSlideCount}
      />

      <Panel open={open || editing} onOpen={editing ? undefined : setOpen} tall={!editing && tab === "text"}>
        {editing ? editPanel : tabPanel}
      </Panel>

      {editing ? (
        <TabBar<EditAction>
          label="Acciones de la foto"
          tabs={
            selLayer
              ? [
                  ...(cells.length ? [{ id: "move" as const, name: "Mover a", icon: <IconMove /> }] : []),
                  { id: "forward", name: "Adelante", icon: <IconForward />, disabled: order === layers.length - 1 },
                  { id: "backward", name: "Atrás", icon: <IconBackward />, disabled: order === 0 },
                  { id: "remove", name: "Quitar", icon: <IconTrash />, danger: true },
                ]
              : selPhoto
                ? [
                    { id: "replace", name: "Cambiar", icon: <IconReplace /> },
                    { id: "move", name: "Mover a", icon: <IconMove /> },
                    { id: "remove", name: "Quitar", icon: <IconTrash />, danger: true },
                  ]
                : [{ id: "replace", name: "Añadir desde el teléfono", icon: <IconPhotos /> }]
          }
          value={null}
          onChange={doAction}
        />
      ) : (
        <TabBar<Tab>
          label="Herramientas del carrusel"
          tabs={[
            { id: "design", name: "Diseño", icon: <IconTemplate /> },
            { id: "photos", name: "Fotos", icon: <IconPhotos /> },
            { id: "format", name: "Formato", icon: <IconFormat /> },
            { id: "text", name: "Créditos", icon: <IconText /> },
          ]}
          value={tab}
          onChange={openTab}
        />
      )}

      {props.exporting && (
        <ExportSheet
          makeSlides={props.makeSlides}
          preset={preset}
          slideCount={slideCount}
          warning={[
            emptyCells ? `${count(emptyCells, "espacio vacío saldrá", "espacios vacíos saldrán")} en blanco.` : "",
            spare.length ? `${count(spare.length, "foto sin ubicar no saldrá", "fotos sin ubicar no saldrán")}.` : "",
          ]
            .filter(Boolean)
            .join(" ")}
          onClose={() => props.onExporting(false)}
        />
      )}
    </div>
  );
}
