// Paso 2 en el teléfono (V2 de Figma): una diapositiva a tamaño real con la siguiente asomando,
// que se recorre deslizando. Tocar una foto la edita y la barra de abajo pasa a sus acciones.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type TouchList } from "react";
import { Group, Layer as KLayer, Line, Rect as KRect, Shape, Stage } from "react-konva";
import type Konva from "konva";
import { MAX_CELL_ZOOM, PRESETS, canvasSize, pointInPolygon, sliceWindows, type Cell, type Layer, type Photo, type PresetId } from "../geometry.ts";
import { CREDIT_FIELDS, drawCredits, hasCredits, type Credits } from "../credits.ts";
import { placedIndexes, spareIndexes } from "../arrange.ts";
import { PhotoBoard, type PhotoBoardProps } from "../PhotoBoard.tsx";
import { HI_RES_NOTE, downloadSlides, exportSize, savesViaShare, shareSlides, type ExportFactor, type ExportedSlide } from "../export.ts";
import { BACKGROUND, CANVAS, CellNode, LayerNode } from "../stageNodes.tsx";
import { TemplatePicker } from "../ui.tsx";
import { TabBar, TopBar } from "./PhoneColor.tsx";
import {
  IconBack,
  IconBackward,
  IconFormat,
  IconForward,
  IconMove,
  IconPhotos,
  IconReplace,
  IconTemplate,
  IconText,
  IconTrash,
} from "./icons.tsx";

type Selection = { kind: "layer"; id: string } | { kind: "cell"; index: number } | null;
type Tab = "design" | "photos" | "adjust" | "text";
type EditAction = "replace" | "move" | "forward" | "backward" | "remove";

/** Margen a la izquierda de la diapositiva visible. */
const EDGE = 16;
/** Parte del ancho de pantalla que ocupa una diapositiva: el resto deja asomar la siguiente. */
const SLIDE_SHARE = 0.82;
/** Alto reservado sobre el lienzo para el número de cada diapositiva. */
const NUMBERS_H = 22;
const MAX_SLIDES = 20;

function Sheet({ title, sub, onClose, action, children }: { title: string; sub?: string; onClose: () => void; action: ReactNode; children: ReactNode }) {
  return (
    <div className="ph-sheet-wrap">
      <button type="button" className="ph-sheet-backdrop" aria-label="Cerrar" onClick={onClose} />
      <section className="ph-sheet" role="dialog" aria-label={title}>
        <span className="ph-sheet-grip" aria-hidden="true" />
        <header className="ph-sheet-head">
          <div>
            <h2 className="ph-sheet-title">{title}</h2>
            {sub && <p className="ph-note">{sub}</p>}
          </div>
          {action}
        </header>
        <div className="ph-sheet-body">{children}</div>
      </section>
    </div>
  );
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === "AbortError";

function ExportSheet({
  makeSlides,
  preset,
  slideCount,
  warning,
  onClose,
}: {
  makeSlides: (factor: ExportFactor, signal?: AbortSignal) => Promise<ExportedSlide[]>;
  preset: PresetId;
  slideCount: number;
  warning: string;
  onClose: () => void;
}) {
  const [factor, setFactor] = useState<ExportFactor>(1);
  const size = exportSize(preset, factor);
  const [slides, setSlides] = useState<ExportedSlide[] | null>(null);
  const [urls, setUrls] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"share" | "save" | null>(null);
  const doneTimer = useRef(0);
  const flash = (what: "share" | "save") => {
    setDone(what);
    clearTimeout(doneTimer.current);
    doneTimer.current = window.setTimeout(() => setDone(null), 2200);
  };
  useEffect(() => () => clearTimeout(doneTimer.current), []);

  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // Las diapositivas se preparan al abrir la hoja: así "Compartir" abre el menú en el mismo toque
  // (el navegador lo rechaza si pasa demasiado tiempo entre el toque y la llamada).
  useEffect(() => {
    const abort = new AbortController();
    let made: string[] = [];
    setSlides(null);
    setUrls([]);
    setNote("");
    setDone(null);
    // En fila: si se cambia el tamaño a mitad de camino, la nueva tanda espera a que termine la anterior
    // para no tener las dos en memoria.
    const job = queue.current.then(() => (abort.signal.aborted ? null : makeSlides(factor, abort.signal)));
    queue.current = job.catch(() => null);
    job.then(
      (s) => {
        if (abort.signal.aborted || !s) return;
        made = s.map((x) => URL.createObjectURL(x.blob));
        setSlides(s);
        setUrls(made);
      },
      (err) => !abort.signal.aborted && setNote(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      abort.abort();
      made.forEach((u) => URL.revokeObjectURL(u));
    };
    // Una vez por apertura de la hoja y por cambio de tamaño.
  }, [factor]);

  const share = async () => {
    if (!slides) return;
    setBusy(true);
    setNote("");
    try {
      if (await shareSlides(slides)) flash("share");
      else setNote("Este navegador no puede compartir archivos. Usa Guardar en el teléfono.");
    } catch (err) {
      // `canShare` no avisa del tope de peso de algunos navegadores: se sabe recién al intentarlo.
      if (!isAbort(err)) setNote(`El navegador no pudo compartir las imágenes. Usa Guardar en el teléfono${factor === 2 ? " o elige 1080 px" : ""}.`);
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!slides) return;
    setBusy(true);
    setNote("");
    try {
      if (savesViaShare()) {
        // En iPhone la única vía a Fotos es la hoja de compartir: "Guardar imágenes".
        const shared = await shareSlides(slides).catch((err: unknown) => {
          if (isAbort(err)) throw err;
          return false;
        });
        if (shared) flash("save");
        else {
          await downloadSlides(slides);
          setNote("Se guardaron en Archivos › Descargas.");
        }
      } else {
        await downloadSlides(slides);
        flash("save");
        setNote(`${slides.length} ${slides.length === 1 ? "imagen guardada" : "imágenes guardadas"} en Descargas.`);
      }
    } catch (err) {
      if (!isAbort(err)) setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Listo para publicar" sub={`${slideCount} ${slideCount === 1 ? "diapositiva" : "diapositivas"} · JPG ${size.width}×${size.height} · en orden`} onClose={onClose} action={<button type="button" className="ph-ghost" onClick={onClose}>Cerrar</button>}>
      <div className="ph-export-strip">
        {slides
          ? urls.map((u, i) => (
              <figure key={u} className="ph-export-item">
                <img src={u} alt={`Diapositiva ${i + 1}`} />
                <figcaption>{i + 1}</figcaption>
              </figure>
            ))
          : !note && <p className="ph-note ph-note-pad">Preparando las diapositivas…</p>}
      </div>
      {warning && <p className="ph-status">{warning}</p>}
      <div className="ph-chips" role="group" aria-label="Resolución">
        {([1, 2] as const).map((f) => (
          <button key={f} type="button" className="ph-chip" aria-pressed={factor === f} disabled={busy} onClick={() => setFactor(f)}>
            {f === 1 ? "Instagram" : "Alta resolución"} · {exportSize(preset, f).width} px
          </button>
        ))}
      </div>
      {factor === 2 && <p className="ph-note">{HI_RES_NOTE}</p>}
      <button
        type="button"
        className="ph-cta ph-cta-block ph-progress"
        data-state={!slides && !note ? "loading" : done === "share" ? "done" : undefined}
        disabled={!slides || busy}
        onClick={share}
      >
        <span className="ph-progress-bar" aria-hidden="true" />
        <span className="ph-progress-label" key={!slides ? "loading" : done === "share" ? "done" : "ready"}>
          {!slides && !note ? (
            "Preparando diapositivas…"
          ) : done === "share" ? (
            <>
              <IconCheckDraw /> Compartido
            </>
          ) : (
            factor === 1 ? "Compartir en Instagram" : "Compartir"
          )}
        </span>
      </button>
      <button type="button" className="ph-outline ph-cta-block ph-progress" data-state={done === "save" ? "done-outline" : undefined} disabled={!slides || busy} onClick={save}>
        <span className="ph-progress-label" key={done === "save" ? "done" : "ready"}>
          {done === "save" ? (
            <>
              <IconCheckDraw /> Guardado
            </>
          ) : (
            "Guardar en el teléfono"
          )}
        </span>
      </button>
      {!note && (savesViaShare() || slideCount > 1) && (
        <p className="ph-note ph-center">
          {savesViaShare() && "Para guardar en Fotos, elige «Guardar imágenes». "}
          {slideCount > 1 && "Si Instagram las desordena, guárdalas y elígelas desde ahí."}
        </p>
      )}
      {note && (
        <p className="ph-status" role="status">
          {note}
        </p>
      )}
      <p className="ph-note ph-center">Las fotos no salen de este teléfono: todo se procesa en tu navegador.</p>
    </Sheet>
  );
}

/** Check que se dibuja al aparecer (confirmación de Compartir / Guardar). */
function IconCheckDraw() {
  return (
    <svg className="ph-check" width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 10.5 L8.5 15 L16 6" fill="none" stroke="currentColor" strokeWidth="2.5" />
    </svg>
  );
}

/** Foto libre bajo el punto (de arriba hacia abajo), en coordenadas del lienzo. */
function layerAt(layers: Layer[], x: number, y: number): Layer | undefined {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i]!;
    const a = (-l.rotation * Math.PI) / 180;
    const dx = x - l.x;
    const dy = y - l.y;
    const lx = (dx * Math.cos(a) - dy * Math.sin(a)) / l.scale;
    const ly = (dx * Math.sin(a) + dy * Math.cos(a)) / l.scale;
    if (lx >= 0 && ly >= 0 && lx <= l.naturalWidth && ly <= l.naturalHeight) return l;
  }
  return undefined;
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
  selection: Selection;
  onSelection: (s: Selection) => void;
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
  /** Abre el selector de archivos; con una celda elegida, la primera foto va ahí. */
  onPickFiles: () => void;
  onBack: () => void;
  makeSlides: (factor: ExportFactor, signal?: AbortSignal) => Promise<ExportedSlide[]>;
  canExport: boolean;
  message: string;
}) {
  const { preset, slideCount, cells, photos, layers, selection, colorKey, credits } = props;
  const [tab, setTab] = useState<Tab>("design");
  const [exporting, setExporting] = useState(false);
  const [box, setBox] = useState({ w: 390, h: 420 });
  const [current, setCurrent] = useState(0);
  const areaRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  const p = PRESETS[preset];
  const canvas = canvasSize(preset, slideCount);
  const windows = sliceWindows(preset, slideCount);
  const slideW = Math.max(80, Math.min(box.w * SLIDE_SHARE, ((box.h - NUMBERS_H - 28) * p.width) / p.height));
  const viewScale = slideW / p.width;
  const stageW = Math.round(canvas.width * viewScale);
  const stageH = Math.round(canvas.height * viewScale);
  // Con una sola diapositiva va centrada; con varias, la última puede llegar al borde izquierdo.
  const padLeft = slideCount === 1 ? Math.max(EDGE, (box.w - stageW) / 2) : EDGE;
  const padRight = slideCount === 1 ? padLeft : Math.max(EDGE, box.w - slideW - EDGE);
  const editing = selection !== null;

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) setCurrent(Math.min(slideCount - 1, Math.max(0, Math.round(el.scrollLeft / slideW))));
  };
  useEffect(onScroll, [slideW, slideCount]);

  /** Toque sobre el lienzo fuera del modo edición: elige la foto o la celda que hay debajo. */
  const tap = (clientX: number, clientY: number) => {
    const r = stageRef.current?.container().getBoundingClientRect();
    if (!r) return;
    const x = (clientX - r.left) / viewScale;
    const y = (clientY - r.top) / viewScale;
    if (x < 0 || y < 0 || x > canvas.width || y > canvas.height) return;
    const i = cells.findIndex((c) => pointInPolygon(c.points, x, y));
    // Con una foto elegida en el panel Fotos, el toque dice dónde va.
    const { picked, onPicked } = props.board;
    if (picked && tab === "photos") {
      if (i >= 0) moveAndShow(picked, i);
      return onPicked(null);
    }
    const l = layerAt(layers, x, y);
    if (l) return props.onSelection({ kind: "layer", id: l.id });
    if (i >= 0) props.onSelection({ kind: "cell", index: i });
  };

  const selPhoto = selection?.kind === "cell" ? photos[selection.index] : undefined;
  const selLayer = selection?.kind === "layer" ? layers.find((l) => l.id === selection.id) : undefined;
  const selImageId = selPhoto?.imageId ?? selLayer?.imageId;
  const emptyCells = cells.filter((_, i) => !photos[i]).length;
  const filledOrder = placedIndexes(photos, cells.length);
  const spareCount = spareIndexes(photos, cells.length).length;
  /** Mueve la foto y lleva el lienzo a la diapositiva donde quedó. */
  const moveAndShow: PhotoBoardProps["onMove"] = (from, to) => {
    props.board.onMove(from, to);
    const b = cells[to]?.bounds;
    if (b) scrollRef.current?.scrollTo({ left: Math.floor((b.x + b.width / 2) / p.width) * slideW, behavior: "smooth" });
  };
  const openTab = (t: Tab) => {
    props.board.onPicked(null);
    setTab(t);
  };
  const tag =
    selection?.kind === "cell"
      ? selPhoto
        ? `Foto ${filledOrder.indexOf(selection.index) + 1} de ${filledOrder.length} · ${props.colorName}`
        : `Celda ${selection.index + 1} · vacía`
      : selLayer
        ? `Foto libre · ${props.colorName}`
        : "";

  const doAction = (a: EditAction) => {
    if (a === "replace") props.onPickFiles();
    else if (a === "move") {
      setTab("photos");
      props.board.onPicked(selection);
      props.onSelection(null);
    } else if (a === "forward") props.onMove(1);
    else if (a === "backward") props.onMove(-1);
    else if (a === "remove") {
      props.onRemove();
      props.onSelection(null);
    }
  };

  // Pellizcar con dos dedos cambia el zoom de la foto de la celda en edición.
  const touchDist = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);

  return (
    <div className="phone">
      <TopBar
        left={
          <button type="button" className="ph-round" aria-label="Volver a Color" onClick={props.onBack}>
            <IconBack />
          </button>
        }
        title="Carrusel"
        sub={`${slideCount} ${slideCount === 1 ? "diapositiva" : "diapositivas"} · ${p.ratio}`}
        action={
          <button type="button" className="ph-cta" disabled={!props.canExport} onClick={() => setExporting(true)}>
            Exportar
          </button>
        }
      />

      <div ref={areaRef} className="ph-canvas">
        <div
          ref={scrollRef}
          className={`ph-scroller${editing ? " is-editing" : ""}`}
          onScroll={onScroll}
          onClick={(e) => !editing && tap(e.clientX, e.clientY)}
          onTouchStart={(e) => {
            if (e.touches.length === 2 && selPhoto) pinch.current = { dist: touchDist(e.touches), zoom: selPhoto.zoom };
          }}
          onTouchMove={(e) => {
            const pc = pinch.current;
            if (!pc || e.touches.length !== 2 || selection?.kind !== "cell") return;
            const zoom = Math.min(MAX_CELL_ZOOM, Math.max(1, (pc.zoom * touchDist(e.touches)) / pc.dist));
            props.onPatchPhoto(selection.index, { zoom });
          }}
          onTouchEnd={(e) => e.touches.length < 2 && (pinch.current = null)}
        >
          <div className="ph-track" style={{ width: padLeft + stageW + padRight, paddingLeft: padLeft }}>
            <div className="ph-track-inner">
            {windows.map((w, i) => (
              <span key={w.x} className="ph-snap" style={{ left: w.x * viewScale, width: slideW }} aria-hidden="true">
                <span className={`ph-slide-num${i === current ? " is-current" : ""}`}>{i + 1}</span>
              </span>
            ))}
            <div style={{ height: NUMBERS_H }} />
            <Stage ref={stageRef} className="ph-stage" width={stageW} height={stageH} scaleX={viewScale} scaleY={viewScale} listening={editing}>
              <KLayer>
                <KRect width={canvas.width} height={canvas.height} fill={BACKGROUND} onMouseDown={() => props.onSelection(null)} onTouchStart={() => props.onSelection(null)} />
                {cells.map((cell, i) => (
                  <CellNode
                    key={`${props.templateId}-${i}`}
                    cell={cell}
                    radius={props.radius}
                    photo={photos[i]}
                    colorKey={colorKey}
                    selected={selection?.kind === "cell" && selection.index === i}
                    viewScale={viewScale}
                    lockUntilSelected
                    onSelect={() => props.onSelection({ kind: "cell", index: i })}
                    onPhotoChange={(patch) => props.onPatchPhoto(i, patch)}
                  />
                ))}
                {layers.map((l) => (
                  <LayerNode
                    key={l.id}
                    layer={l}
                    colorKey={colorKey}
                    selected={selection?.kind === "layer" && selection.id === l.id}
                    lockUntilSelected
                    onSelect={() => props.onSelection({ kind: "layer", id: l.id })}
                    onChange={(patch) => props.onPatchLayer(l.id, patch)}
                  />
                ))}
              </KLayer>
              <KLayer listening={false}>
                {hasCredits(credits) && <Shape sceneFunc={(ctx) => drawCredits(ctx._context, credits, p.width, p.height, slideCount, 0)} />}
                {windows.slice(1).map((w) => (
                  <Group key={w.x}>
                    <Line points={[w.x, 0, w.x, canvas.height]} stroke={CANVAS.seamUnder} strokeWidth={4 / viewScale} />
                    <Line points={[w.x, 0, w.x, canvas.height]} stroke={CANVAS.seam} strokeWidth={2 / viewScale} dash={[7 / viewScale, 5 / viewScale]} />
                  </Group>
                ))}
              </KLayer>
            </Stage>
            </div>
          </div>
        </div>
        {slideCount > 1 && (
          <div className="ph-dots" aria-hidden="true">
            {windows.map((w, i) => (
              <span key={w.x} className={`ph-dot${i === current ? " is-current" : ""}`} />
            ))}
          </div>
        )}
      </div>

      <section className="ph-panel">
        {editing ? (
          <>
            <div className="ph-edit-head">
              <span className="ph-tag">{tag}</span>
              <button type="button" className="ph-cta" onClick={() => props.onSelection(null)}>
                Listo
              </button>
            </div>
            {selPhoto && selection?.kind === "cell" ? (
              <>
                <label className="ph-row-slider">
                  <span className="ph-row-label">Zoom</span>
                  <span className="ph-row-value">{selPhoto.zoom.toFixed(2).replace(".", ",")}×</span>
                  <input
                    type="range"
                    min={1}
                    max={MAX_CELL_ZOOM}
                    step={0.01}
                    value={selPhoto.zoom}
                    onChange={(e) => props.onPatchPhoto(selection.index, { zoom: Number(e.target.value) })}
                  />
                </label>
                <p className="ph-note">Arrastra para encuadrar · pellizca para zoom</p>
              </>
            ) : selLayer ? (
              <p className="ph-note ph-note-pad">Arrastra para moverla; usa las esquinas para escalarla y girarla.</p>
            ) : (
              <p className="ph-note ph-note-pad">Toca Añadir para elegir la foto de esta celda.</p>
            )}
          </>
        ) : (
          <>
            {(tab === "design" || tab === "text") && (
              <>
                <h2 className="ph-eyebrow">Plantilla</h2>
                <div className="ph-templates">
                  <TemplatePicker value={props.templateId} preset={preset} slideCount={slideCount} onChange={props.onTemplate} />
                </div>
                <div className="ph-row">
                  <span className="ph-row-label">Diapositivas</span>
                  <div className="ph-stepper">
                    <button type="button" className="ph-round" aria-label="Quitar una diapositiva" disabled={slideCount <= 1} onClick={() => props.onSlideCount(slideCount - 1)}>
                      −
                    </button>
                    <output className="ph-stepper-value" aria-live="polite">
                      {slideCount}
                    </output>
                    <button type="button" className="ph-round" aria-label="Añadir una diapositiva" disabled={slideCount >= MAX_SLIDES} onClick={() => props.onSlideCount(slideCount + 1)}>
                      +
                    </button>
                  </div>
                </div>
                <p className={`ph-note${emptyCells || spareCount ? " ph-note-warn" : ""}`}>
                  {props.grading
                    ? "Aplicando color…"
                    : spareCount ? (
                        <>
                          {`${spareCount} ${spareCount === 1 ? "foto sin ubicar" : "fotos sin ubicar"} · `}
                          <button type="button" className="ph-link" onClick={() => openTab("photos")}>
                            ver en Fotos
                          </button>
                        </>
                      )
                    : emptyCells
                      ? `${cells.length - emptyCells} de ${cells.length} celdas con foto · toca una vacía para añadir`
                      : "Toca una foto para editarla"}
                </p>
              </>
            )}
            {tab === "photos" && <PhotoBoard {...props.board} onMove={moveAndShow} />}
            {tab === "adjust" && (
              <div className="ph-form">
                <div className="ph-row">
                  <span className="ph-row-label">Proporción</span>
                  <div className="ph-chips" role="group" aria-label="Proporción">
                    {(Object.entries(PRESETS) as [PresetId, (typeof PRESETS)[PresetId]][]).map(([id, q]) => (
                      <button key={id} type="button" className="ph-chip ph-chip-mono" aria-pressed={preset === id} onClick={() => props.onPreset(id)}>
                        {q.ratio}
                      </button>
                    ))}
                  </div>
                </div>
                {props.templateId ? (
                  <>
                    <label className="ph-row-slider ph-row-inline">
                      <span className="ph-row-label">Espacio</span>
                      <input type="range" min={0} max={80} value={props.gap} onChange={(e) => props.onGap(Number(e.target.value))} />
                      <span className="ph-row-value">{props.gap} px</span>
                    </label>
                    <label className="ph-row-slider ph-row-inline">
                      <span className="ph-row-label">Esquinas</span>
                      <input type="range" min={0} max={120} value={props.radius} onChange={(e) => props.onRadius(Number(e.target.value))} />
                      <span className="ph-row-value">{props.radius} px</span>
                    </label>
                  </>
                ) : (
                  <p className="ph-note">Espacio y esquinas se ajustan en las plantillas con celdas.</p>
                )}
              </div>
            )}
          </>
        )}
        {props.message && (
          <p className="ph-status" role="status">
            {props.message}
          </p>
        )}
      </section>

      {editing ? (
        <TabBar<EditAction>
          tabs={
            selLayer
              ? [
                  ...(cells.length ? [{ id: "move" as const, name: "Mover a", icon: <IconMove /> }] : []),
                  { id: "forward", name: "Adelante", icon: <IconForward /> },
                  { id: "backward", name: "Atrás", icon: <IconBackward /> },
                  { id: "remove", name: "Quitar", icon: <IconTrash />, danger: true },
                ]
              : [
                  { id: "replace", name: selPhoto ? "Cambiar foto" : "Añadir foto", icon: <IconReplace /> },
                  ...(selPhoto ? [{ id: "move" as const, name: "Mover a", icon: <IconMove /> }] : []),
                  ...(selPhoto ? [{ id: "remove" as const, name: "Quitar", icon: <IconTrash />, danger: true }] : []),
                ]
          }
          value={null}
          onChange={doAction}
        />
      ) : (
        <TabBar<Tab>
          tabs={[
            { id: "design", name: "Diseño", icon: <IconTemplate /> },
            { id: "photos", name: "Fotos", icon: <IconPhotos /> },
            { id: "adjust", name: "Ajustes", icon: <IconFormat /> },
            { id: "text", name: "Texto", icon: <IconText /> },
          ]}
          value={tab}
          onChange={openTab}
        />
      )}

      {tab === "text" && !editing && (
        <Sheet
          title="Créditos"
          sub="Salen en la última diapositiva"
          onClose={() => setTab("design")}
          action={
            <button type="button" className="ph-cta" onClick={() => setTab("design")}>
              Listo
            </button>
          }
        >
          {CREDIT_FIELDS.map((f) => (
            <label key={f.key} className="ph-field">
              <span className="ph-field-label">{f.label}</span>
              <input
                type="text"
                value={credits[f.key]}
                placeholder={f.placeholder}
                maxLength={80}
                autoComplete="off"
                onChange={(e) => props.onCredits({ ...credits, [f.key]: e.target.value })}
              />
            </label>
          ))}
          <div className="ph-row">
            <span className="ph-row-label">Texto</span>
            <div className="ph-chips" role="group" aria-label="Color del texto">
              <button type="button" className="ph-chip" aria-pressed={credits.tone === "light"} onClick={() => props.onCredits({ ...credits, tone: "light" })}>
                Claro
              </button>
              <button type="button" className="ph-chip" aria-pressed={credits.tone === "dark"} onClick={() => props.onCredits({ ...credits, tone: "dark" })}>
                Oscuro
              </button>
            </div>
          </div>
        </Sheet>
      )}

      {exporting && (
        <ExportSheet
          makeSlides={props.makeSlides}
          preset={preset}
          slideCount={slideCount}
          warning={[
            emptyCells ? `${emptyCells} ${emptyCells === 1 ? "celda vacía saldrá" : "celdas vacías saldrán"} en blanco.` : "",
            spareCount ? `${spareCount} ${spareCount === 1 ? "foto sin ubicar no saldrá" : "fotos sin ubicar no saldrán"}.` : "",
          ]
            .filter(Boolean)
            .join(" ")}
          onClose={() => setExporting(false)}
        />
      )}
    </div>
  );
}
