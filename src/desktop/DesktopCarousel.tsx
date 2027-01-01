// Paso 2 en escritorio: lienzo al centro, controles de vista, bandeja de fotos abajo y un solo panel
// a la derecha. El estado del carrusel vive en App; aquí solo está cómo se mira.
import { useEffect, useRef, useState } from "react";
import { PRESETS, layerBounds, sliceWindows, type Cell, type Layer, type Photo, type Rect } from "../geometry.ts";
import { placedIndexes, spareIndexes, type Slot } from "../arrange.ts";
import type { PhotoBoardProps } from "../PhotoBoard.tsx";
import type { ExportFactor, ExportedSlide } from "../export.ts";
import { Stepper } from "../ui.tsx";
import { Canvas, type CanvasHandle } from "./Canvas.tsx";
import { ExportDialog } from "./ExportDialog.tsx";
import { Panel, type CarouselSettings, type PhotoActions } from "./Panel.tsx";
import { Tray } from "./Tray.tsx";
import { KEY_MOD, type Selection } from "./types.ts";
import type { View } from "./view.ts";
import "./carousel.css";

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.matches('input:not([type="range"]), select, textarea'));

export function DesktopCarousel(props: {
  settings: CarouselSettings;
  onSlideCount: (n: number) => void;
  maxSlides: number;
  cells: Cell[];
  photos: Record<number, Photo>;
  layers: Layer[];
  selection: Selection;
  onSelection: (s: Selection) => void;
  colorKey: string | null;
  colorName: string;
  grading: boolean;
  board: PhotoBoardProps;
  onPatchPhoto: (index: number, patch: Partial<Photo>) => void;
  onPatchLayer: (id: string, patch: Partial<Layer>) => void;
  onRemove: () => void;
  onOrder: (dir: 1 | -1) => void;
  onFiles: (files: FileList, cell?: number) => void;
  exporting: boolean;
  onExporting: (open: boolean) => void;
  makeSlides: (factor: ExportFactor, signal?: AbortSignal) => Promise<ExportedSlide[]>;
}) {
  const { settings, cells, photos, layers, selection, board } = props;
  const { preset, slideCount } = settings;
  const [view, setView] = useState<View>("auto");
  const [shown, setShown] = useState<{ scale: number; mode: "all" | "height" | "custom" }>({ scale: 1, mode: "all" });
  const [tray, setTray] = useState(true);
  const [panel, setPanel] = useState(true);
  const canvasRef = useRef<CanvasHandle>(null);

  const windows = sliceWindows(preset, slideCount);
  // Un toque de 1 px por el redondeo no cuenta como estar en esa diapositiva.
  const slidesOf = (r: Rect) => windows.flatMap((w, i) => (r.x < w.x + w.width - 1 && r.x + r.width > w.x + 1 ? [i] : []));
  const spare = spareIndexes(photos, cells.length);
  const placed = placedIndexes(photos, cells.length);
  const empty = cells.length - placed.length;

  // Lo elegido para mover puede haber dejado de existir.
  const picked = board.picked && (board.picked.kind === "cell" ? photos[board.picked.index] : layers.some((l) => l.id === (board.picked as { id: string }).id)) ? board.picked : null;
  const placing = picked !== null && cells.length > 0;
  const active = picked ?? selection;
  const photo = active?.kind === "cell" ? photos[active.index] : undefined;
  const layer = active?.kind === "layer" ? layers.find((l) => l.id === active.id) : undefined;

  const select = (s: Selection) => {
    if (board.picked) board.onPicked(null);
    props.onSelection(s);
  };
  const close = () => select(null);
  const pick = () => active && board.onPicked(active);
  const remove = () => {
    if (picked) {
      board.onRemove(picked);
      board.onPicked(null);
    } else {
      props.onRemove();
      props.onSelection(null);
    }
  };

  const actions: PhotoActions | null =
    active && (photo || layer)
      ? {
          slot: active,
          photo,
          layer,
          placing: picked !== null,
          spare: active.kind === "cell" && active.index >= cells.length,
          title:
            active.kind === "layer"
              ? `Foto suelta ${layers.indexOf(layer!) + 1} de ${layers.length}`
              : active.index >= cells.length
                ? "Foto sin ubicar"
                : `Foto ${placed.indexOf(active.index) + 1} de ${placed.length}`,
          slides: layer ? slidesOf(layerBounds(layer)) : active.kind === "cell" && cells[active.index] ? slidesOf(cells[active.index]!.bounds) : [],
          hasCells: cells.length > 0,
          colored: board.colored,
          colorName: props.colorName,
          layerPos: layer && { index: layers.indexOf(layer), count: layers.length },
          onPatchPhoto: (patch) => active.kind === "cell" && props.onPatchPhoto(active.index, patch),
          onPatchLayer: (patch) => layer && props.onPatchLayer(layer.id, patch),
          onReplace: () => active.kind === "cell" && board.onAdd(active.index),
          onPlace: pick,
          onLoosen: () => {
            if (active.kind === "cell") board.onLoosen(active.index);
            board.onPicked(null);
          },
          onOrder: props.onOrder,
          onRemove: remove,
          onClose: close,
        }
      : null;

  const dropSlot = (from: Slot, cell: number | null) => {
    if (cell !== null) board.onMove(from, cell);
    // Fuera de los espacios (o en la plantilla Libre) la foto queda suelta; una suelta ya lo está.
    else if (from.kind === "cell") board.onLoosen(from.index);
    board.onPicked(null);
  };

  // Supr y Retroceso los atiende App, que sabe si hay algo elegido.
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || typing(e.target) || props.exporting) return;
    if (e.key === "Escape" && active) return close();
    if (e.shiftKey && e.code === "Digit1") return setView("all");
    if (e.shiftKey && e.code === "Digit2") return setView("height");
    if (e.ctrlKey || e.metaKey) {
      if (e.key !== "+" && e.key !== "=" && e.key !== "-") return;
      e.preventDefault();
      return canvasRef.current?.zoomBy(e.key === "-" ? 1 / 1.25 : 1.25);
    }
    if (e.altKey) return;
    if (e.key.toLowerCase() === "m" && active && !picked && cells.length) return pick();
    if (picked) return;
    if (layer && e.key === "]") return props.onOrder(1);
    if (layer && e.key === "[") return props.onOrder(-1);
    // Flechas: mueven la foto suelta, o el encuadre de la foto de un espacio. En un deslizador son suyas.
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir || (e.target instanceof HTMLInputElement)) return;
    if (layer) {
      e.preventDefault();
      const d = e.shiftKey ? 50 : 5;
      props.onPatchLayer(layer.id, { x: layer.x + dir[0]! * d, y: layer.y + dir[1]! * d });
    } else if (photo && active?.kind === "cell") {
      e.preventDefault();
      const d = e.shiftKey ? 0.1 : 0.02;
      const clamp = (v: number) => Math.min(1, Math.max(0, v));
      // La foto sigue la flecha: moverla a la derecha muestra más de su lado izquierdo.
      props.onPatchPhoto(active.index, { focusX: clamp(photo.focusX - dir[0]! * d), focusY: clamp(photo.focusY - dir[1]! * d) });
    }
  };
  const keyRef = useRef(onKey);
  keyRef.current = onKey;
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const warnings = [
    ...(empty > 0 ? [{ text: `${empty} ${empty === 1 ? "espacio vacío saldrá" : "espacios vacíos saldrán"} en blanco.` }] : []),
    ...(spare.length > 0
      ? [
          {
            text: `${spare.length} ${spare.length === 1 ? "foto sin ubicar no saldrá" : "fotos sin ubicar no saldrán"}.`,
            action: {
              label: "Ver en la bandeja",
              onClick: () => {
                setTray(true);
                props.onExporting(false);
              },
            },
          },
        ]
      : []),
  ];
  const q = PRESETS[preset];
  const mode = shown.mode;

  return (
    <div className={`dw${panel ? "" : " no-panel"}`}>
      <main className="dw-work">
        <Canvas
          ref={canvasRef}
          preset={preset}
          slideCount={slideCount}
          templateId={settings.templateId}
          cells={cells}
          radius={settings.radius}
          photos={photos}
          layers={layers}
          credits={settings.credits}
          colorKey={props.colorKey}
          selection={picked ? null : selection}
          onSelection={select}
          placing={placing}
          onPlace={(i) => {
            if (picked) board.onMove(picked, i);
            board.onPicked(null);
          }}
          onPatchPhoto={props.onPatchPhoto}
          onPatchLayer={props.onPatchLayer}
          onDropSlot={dropSlot}
          onFiles={props.onFiles}
          onOpenCell={(i) => board.onAdd(i)}
          view={view}
          onView={setView}
          onResolved={setShown}
        />
        <div className="dw-bar" role="group" aria-label="Diapositivas y vista">
          <p className="dw-info">
            <span className="dw-spec">
              {q.ratio} · {q.width}×{q.height}
            </span>
            {props.grading ? (
              <span className="dk-warn">Aplicando color…</span>
            ) : (
              empty > 0 && placed.length > 0 && <span className="dk-warn">{empty === 1 ? "1 espacio vacío" : `${empty} espacios vacíos`}</span>
            )}
          </p>
          <div className="dw-slides">
            <span>Diapositivas</span>
            <Stepper value={slideCount} min={1} max={props.maxSlides} onChange={props.onSlideCount} />
          </div>
          <div className="dw-view">
            <button type="button" className="dw-fit" aria-pressed={mode === "all"} title="Ver todo el carrusel (Mayús + 1)" onClick={() => setView("all")}>
              Ver todo
            </button>
            <button type="button" className="dw-fit" aria-pressed={mode === "height"} title="Llenar el alto (Mayús + 2)" onClick={() => setView("height")}>
              Grande
            </button>
            <span className="dw-zoom">
              <button type="button" className="dk-icon-btn" aria-label="Alejar" title={`Alejar (${KEY_MOD} y −)`} onClick={() => canvasRef.current?.zoomBy(1 / 1.25)}>
                −
              </button>
              <output aria-label="Escala del lienzo">{Math.round(shown.scale * 100)} %</output>
              <button type="button" className="dk-icon-btn" aria-label="Acercar" title={`Acercar (${KEY_MOD} y +)`} onClick={() => canvasRef.current?.zoomBy(1.25)}>
                +
              </button>
            </span>
            <button
              type="button"
              className="dk-icon-btn dw-panel-btn"
              aria-pressed={panel}
              aria-label="Panel"
              title={panel ? "Ocultar el panel" : "Mostrar el panel"}
              onClick={() => setPanel(!panel)}
            >
              <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <rect x="2.5" y="3.5" width="15" height="13" />
                <path d="M12.5 3.5v13" />
                {panel && <rect x="12.5" y="3.5" width="5" height="13" fill="currentColor" />}
              </svg>
            </button>
          </div>
        </div>
        <Tray
          board={board}
          cellSlides={cells.map((c) => slidesOf(c.bounds))}
          selection={selection}
          onSelect={select}
          onFiles={props.onFiles}
          open={tray}
          onToggle={() => setTray(!tray)}
        />
      </main>
      {panel && <Panel settings={settings} photo={actions} />}
      {props.exporting && <ExportDialog makeSlides={props.makeSlides} slideCount={slideCount} preset={preset} warnings={warnings} onClose={() => props.onExporting(false)} />}
    </div>
  );
}
