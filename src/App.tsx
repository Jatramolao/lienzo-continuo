import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Group, Image as KImage, Layer as KLayer, Line, Rect as KRect, Shape, Stage, Text, Transformer } from "react-konva";
import type Konva from "konva";
import {
  MAX_CELL_ZOOM,
  PRESETS,
  canvasSize,
  centeredLayer,
  focusFromOffset,
  newPhoto,
  photoRectInCell,
  pointInPolygon,
  sliceWindows,
  tracePolygon,
  type Cell,
  type Layer,
  type Photo,
  type PresetId,
} from "./geometry.ts";
import { TEMPLATES, templateCells } from "./templates.ts";
import { downloadSlides, exportSlides, shareSlides, type FilledCell } from "./export.ts";
import { claimImages, discardImages, getImage, importImage, retainOnly, setGraded } from "./images.ts";
import { LOOKS } from "./color/looks.ts";
import { parseSettings, settingsFromLook, settingsKey, type ColorSettings } from "./color/settings.ts";
import { ColorStep } from "./ColorStep.tsx";
import { CREDIT_FIELDS, EMPTY_CREDITS, drawCredits, hasCredits, parseCredits, type Credits } from "./credits.ts";
import { FilmEdge, FormatPicker, Slider, Stepper, TemplatePicker, Wordmark, useCompactLandscape } from "./ui.tsx";

/** Fondo del lienzo; forma parte de las imágenes exportadas. */
const BACKGROUND = "#f8fafc";
// Colores que dibuja Konva (no lee variables CSS). Ninguno se exporta salvo el fondo.
const CANVAS = {
  seam: "#F2A93B",
  seamUnder: "rgba(26, 21, 18, 0.28)",
  empty: "#E3E7E5",
  emptyMark: "#97A09C",
  outline: "rgba(26, 21, 18, 0.14)",
  select: "#FFFFFF",
  selectUnder: "rgba(26, 21, 18, 0.6)",
};
/** Margen lateral de la tira de película alrededor del lienzo, en px de pantalla. */
const FILM_INSET = 12;
/** Margen superior e inferior de la tira (donde van las perforaciones y la impresión de borde). */
const FILM_PAD = 34;
const FILM_PAD_COMPACT = 20;
const MAX_SLIDES = 20;

type Selection = { kind: "layer"; id: string } | { kind: "cell"; index: number } | null;

/**
 * Copia reducida de la foto para dibujarla en el editor; null si ya no está en el registro.
 * Con un Look elegido devuelve la copia con color si ya está lista, y si no, la original.
 */
function previewOf(imageId: string | undefined, colorKey: string | null): ImageBitmap | null {
  const e = imageId ? getImage(imageId) : undefined;
  if (!e) return null;
  if (colorKey && e.graded?.key === colorKey) return e.graded.bitmap;
  return e.preview;
}

const COLOR_KEY = "lienzo:color:v1";
function loadColor(): ColorSettings | null {
  try {
    const v = localStorage.getItem(COLOR_KEY);
    return v ? parseSettings(JSON.parse(v)) : null;
  } catch {
    return null;
  }
}
function saveColor(c: ColorSettings | null): void {
  try {
    if (c) localStorage.setItem(COLOR_KEY, JSON.stringify(c));
    else localStorage.removeItem(COLOR_KEY);
  } catch {
    /* sin almacenamiento la app funciona igual */
  }
}

type Step = "color" | "carousel";

const CREDITS_KEY = "lienzo:creditos:v1";
function loadCredits(): Credits {
  try {
    const v = localStorage.getItem(CREDITS_KEY);
    return v ? parseCredits(JSON.parse(v)) : EMPTY_CREDITS;
  } catch {
    return EMPTY_CREDITS;
  }
}

function CellNode({
  cell,
  radius,
  photo,
  colorKey,
  selected,
  viewScale,
  onSelect,
  onPhotoChange,
}: {
  cell: Cell;
  radius: number;
  photo: Photo | undefined;
  colorKey: string | null;
  selected: boolean;
  viewScale: number;
  onSelect: () => void;
  onPhotoChange: (patch: Partial<Photo>) => void;
}) {
  const rect = cell.bounds;
  const image = previewOf(photo?.imageId, colorKey);
  const p = photo ? photoRectInCell(rect, photo) : null;
  const trace = (ctx: Konva.Context) => tracePolygon(ctx, cell.points, radius, -rect.x, -rect.y);
  const outline = (ctx: Konva.Context, shape: Konva.Shape) => {
    trace(ctx);
    ctx.strokeShape(shape);
  };

  return (
    <Group x={rect.x} y={rect.y}>
      <Group clipFunc={trace}>
        <KRect
          width={rect.width}
          height={rect.height}
          fill={CANVAS.empty}
          onMouseDown={onSelect}
          onTouchStart={onSelect}
        />
        {photo && image && p && (
          <KImage
            image={image}
            x={p.x}
            y={p.y}
            width={p.width}
            height={p.height}
            draggable
            onMouseDown={onSelect}
            onTouchStart={onSelect}
            onDragMove={(e) => {
              const n = e.target;
              n.x(Math.min(0, Math.max(rect.width - p.width, n.x())));
              n.y(Math.min(0, Math.max(rect.height - p.height, n.y())));
            }}
            onDragEnd={(e) => {
              onPhotoChange(focusFromOffset(rect, { x: e.target.x(), y: e.target.y(), width: p.width, height: p.height }));
            }}
            onWheel={(e) => {
              e.evt.preventDefault();
              const factor = e.evt.deltaY < 0 ? 1.08 : 1 / 1.08;
              onPhotoChange({ zoom: Math.min(MAX_CELL_ZOOM, Math.max(1, photo.zoom * factor)) });
            }}
          />
        )}
      </Group>
      {!photo && (
        <Text
          text="+"
          width={rect.width}
          height={rect.height}
          align="center"
          verticalAlign="middle"
          fontSize={Math.min(rect.width, rect.height) * 0.22}
          fontStyle="300"
          fill={CANVAS.emptyMark}
          listening={false}
        />
      )}
      {selected ? (
        <>
          <Shape sceneFunc={outline} stroke={CANVAS.selectUnder} strokeWidth={6 / viewScale} listening={false} />
          <Shape sceneFunc={outline} stroke={CANVAS.select} strokeWidth={2.5 / viewScale} listening={false} />
        </>
      ) : (
        <Shape sceneFunc={outline} stroke={CANVAS.outline} strokeWidth={1 / viewScale} listening={false} />
      )}
    </Group>
  );
}

function LayerNode({
  layer,
  colorKey,
  selected,
  onSelect,
  onChange,
}: {
  layer: Layer;
  colorKey: string | null;
  selected: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<Layer>) => void;
}) {
  const image = previewOf(layer.imageId, colorKey);
  const nodeRef = useRef<Konva.Image>(null);
  const trRef = useRef<Konva.Transformer>(null);

  useEffect(() => {
    if (selected && trRef.current && nodeRef.current) {
      trRef.current.nodes([nodeRef.current]);
      trRef.current.getLayer()?.batchDraw();
    }
  }, [selected, image]);

  if (!image) return null;
  return (
    <>
      <KImage
        ref={nodeRef}
        image={image}
        x={layer.x}
        y={layer.y}
        width={layer.naturalWidth}
        height={layer.naturalHeight}
        scaleX={layer.scale}
        scaleY={layer.scale}
        rotation={layer.rotation}
        draggable
        onMouseDown={onSelect}
        onTouchStart={onSelect}
        onDragEnd={(e) => onChange({ x: e.target.x(), y: e.target.y() })}
        onTransformEnd={(e) => {
          const n = e.target;
          onChange({ x: n.x(), y: n.y(), scale: n.scaleX(), rotation: n.rotation() });
        }}
      />
      {selected && (
        <Transformer
          ref={trRef}
          keepRatio
          rotateEnabled
          enabledAnchors={["top-left", "top-right", "bottom-left", "bottom-right"]}
          borderStroke={CANVAS.select}
          borderStrokeWidth={2}
          anchorStroke={CANVAS.selectUnder}
          anchorFill={CANVAS.select}
          anchorSize={11}
          anchorCornerRadius={2}
        />
      )}
    </>
  );
}

export function App() {
  const [preset, setPreset] = useState<PresetId>("portrait");
  const [slideCount, setSlideCount] = useState(3);
  const [templateId, setTemplateId] = useState<string>("cover-details");
  const [gap, setGap] = useState(16);
  const [radius, setRadius] = useState(0);
  const [photos, setPhotos] = useState<Record<number, Photo>>({});
  const [layers, setLayers] = useState<Layer[]>([]);
  const [selection, setSelection] = useState<Selection>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [dragging, setDragging] = useState(false);
  const [step, setStep] = useState<Step>("color");
  const [color, setColorState] = useState<ColorSettings | null>(loadColor);
  const setColor = (c: ColorSettings | null) => {
    setColorState(c);
    saveColor(c);
  };
  const colorKey = color ? settingsKey(color) : null;
  const [activeId, setActiveId] = useState<string | undefined>(undefined);
  const [credits, setCreditsState] = useState<Credits>(loadCredits);
  const setCredits = (c: Credits) => {
    setCreditsState(c);
    try {
      localStorage.setItem(CREDITS_KEY, JSON.stringify(c));
    } catch {
      /* sin almacenamiento la app funciona igual */
    }
  };
  // Las fuentes de los créditos se cargan bajo demanda: al llegar, se vuelve a dibujar el lienzo.
  const [, setFontsTick] = useState(0);
  useEffect(() => {
    void document.fonts.ready.then(() => setFontsTick((t) => t + 1));
  }, []);
  /** Sube cada vez que una copia con color queda lista, para volver a dibujar. */
  const [, setGradedTick] = useState(0);
  const [grading, setGrading] = useState(false);
  const [lookThumbs, setLookThumbs] = useState<Record<string, string>>({});
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const [wrapWidth, setWrapWidth] = useState(900);
  const [wrapHeight, setWrapHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(() => window.innerHeight);
  const compact = useCompactLandscape();
  const photosRef = useRef(photos);
  photosRef.current = photos;

  const canvas = useMemo(() => canvasSize(preset, slideCount), [preset, slideCount]);
  const windows = useMemo(() => sliceWindows(preset, slideCount), [preset, slideCount]);
  const filmPadBlock = compact ? FILM_PAD_COMPACT : FILM_PAD;
  // Con la página en columna, el lienzo ocupa el ancho disponible sin pasar de ~58% del alto de la
  // ventana (una sola diapositiva vertical no debe obligar a desplazarse para ver los controles).
  // En móvil horizontal la página no se desplaza: el lienzo se ajusta a la altura que le deja el diseño.
  const maxStageHeight = compact ? wrapHeight - filmPadBlock * 2 : Math.max(220, viewportHeight * 0.58);
  const viewScale = Math.max(
    0.01,
    Math.min((wrapWidth - FILM_INSET * 2) / canvas.width, maxStageHeight / canvas.height),
  );
  const stageWidth = Math.floor(canvas.width * viewScale);
  const stageHeight = Math.floor(canvas.height * viewScale);
  const template = TEMPLATES.find((t) => t.id === templateId);
  const cells = useMemo(
    () =>
      template
        ? templateCells(template, { slideWidth: PRESETS[preset].width, slideHeight: PRESETS[preset].height, slideCount }, gap)
        : [],
    [template, preset, slideCount, gap],
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      setWrapWidth(el.clientWidth);
      setWrapHeight(el.clientHeight);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    // También en `resize`: leer el tamaño fuerza un diseño actualizado y no depende de cuándo
    // entregue el navegador el aviso del observador (al girar el teléfono llega con un cuadro de retraso).
    const onResize = () => {
      setViewportHeight(window.innerHeight);
      measure();
    };
    window.addEventListener("resize", onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onResize);
    };
    // El lienzo solo existe en el paso Carrusel: se vuelve a medir al entrar en él.
  }, [step]);

  // Si la plantilla cambia y la celda seleccionada ya no existe, se deselecciona.
  useEffect(() => {
    setSelection((s) => (s?.kind === "cell" && s.index >= cells.length ? null : s));
  }, [cells.length]);

  const cellAt = useCallback(
    (clientX: number, clientY: number): number => {
      const box = stageRef.current?.container().getBoundingClientRect();
      if (!box) return -1;
      const x = (clientX - box.left) / viewScale;
      const y = (clientY - box.top) / viewScale;
      return cells.findIndex((c) => pointInPolygon(c.points, x, y));
    },
    [cells, viewScale],
  );

  /** Reparte archivos: empieza en `startCell` y rellena las celdas vacías; el resto pasa a capas libres. */
  const addFiles = useCallback(
    async (files: FileList | File[], startCell?: number) => {
      // Se abren de una en una: en todo momento hay como mucho un original decodificado.
      const candidates = Array.from(files).filter((f) => f.type.startsWith("image/"));
      if (!candidates.length) return;
      const loaded: Awaited<ReturnType<typeof importImage>>[] = [];
      const failed: string[] = [];
      for (const [i, file] of candidates.entries()) {
        if (candidates.length > 1) setMessage(`Abriendo fotos… ${i + 1} de ${candidates.length}`);
        try {
          loaded.push(await importImage(file));
        } catch {
          failed.push(file.name);
        }
      }
      setMessage(
        failed.length
          ? `No se pudo abrir ${failed.length === 1 ? "esta foto" : "estas fotos"}: ${failed.join(", ")}. Prueba con JPG, PNG o WebP.`
          : "",
      );
      if (!loaded.length) return;

      // Estado actual, no el de cuando empezó la importación: el usuario pudo editar mientras tanto.
      const taken = photosRef.current;
      const nextPhotos: Record<number, Photo> = {};
      const queue = [...loaded];
      let lastCell = -1;
      const place = (cellIndex: number) => {
        const f = queue.shift()!;
        nextPhotos[cellIndex] = newPhoto(f.id, f.naturalWidth, f.naturalHeight);
        lastCell = cellIndex;
      };
      if (startCell !== undefined && startCell >= 0 && startCell < cells.length && queue.length) place(startCell);
      const from = startCell !== undefined && startCell >= 0 ? startCell : 0;
      const order = cells.map((_, i) => i);
      for (const i of [...order.slice(from), ...order.slice(0, from)]) {
        if (!queue.length) break;
        if (taken[i] || nextPhotos[i]) continue;
        place(i);
      }
      const rest = queue;

      // Las imágenes pasan a ser del estado: desde aquí se liberan cuando nadie las referencia.
      claimImages(loaded.map((f) => f.id));
      if (Object.keys(nextPhotos).length) {
        setPhotos((prev) => ({ ...prev, ...nextPhotos }));
        setSelection({ kind: "cell", index: lastCell });
      }
      if (rest.length) {
        const added = rest.map((f) => centeredLayer(crypto.randomUUID(), f.id, f.naturalWidth, f.naturalHeight, canvas));
        setLayers((prev) => [...prev, ...added]);
        setSelection({ kind: "layer", id: added[added.length - 1]!.id });
      }
      discardImages(loaded.map((f) => f.id)); // no-op si todas se usaron; cubre cualquier resto sin dueño
    },
    [canvas, cells],
  );

  // Libera la memoria de las fotos que ya no están en ninguna celda ni capa.
  useEffect(() => {
    retainOnly(new Set([...Object.values(photos).map((p) => p.imageId), ...layers.map((l) => l.imageId)]));
  }, [photos, layers]);

  // Fotos en uso, en el orden del carrusel (celdas y luego capas libres).
  const usedIds = useMemo(() => {
    const ids = [
      ...Object.keys(photos)
        .map(Number)
        .sort((a, b) => a - b)
        .map((i) => photos[i]!.imageId),
      ...layers.map((l) => l.imageId),
    ];
    return [...new Set(ids)];
  }, [photos, layers]);
  const usedKey = usedIds.join("|");

  // La foto que se mira en el paso Color: la elegida, o la primera si esa ya no está.
  const shownId = activeId && usedIds.includes(activeId) ? activeId : usedIds[0];

  // Aplica el color a las copias de edición que no lo tienen al día, de una en una y empezando por
  // la foto que se está mirando. Espera un momento tras el último cambio: un deslizador no lanza
  // un cálculo por cada paso.
  useEffect(() => {
    if (!color || !colorKey) {
      setGrading(false);
      return;
    }
    const ordered = shownId ? [shownId, ...usedIds.filter((id) => id !== shownId)] : usedIds;
    const todo = ordered.filter((id) => {
      const e = getImage(id);
      return e && e.graded?.key !== colorKey;
    });
    if (!todo.length) {
      setGrading(false);
      return;
    }
    let cancelled = false;
    setGrading(true);
    const timer = setTimeout(async () => {
      const { gradeImage } = await import("./color/pipeline.ts");
      for (const id of todo) {
        if (cancelled) break;
        const e = getImage(id);
        if (!e) continue;
        try {
          const bitmap = await gradeImage(e.preview, color);
          if (cancelled) {
            bitmap.close();
            break;
          }
          setGraded(id, colorKey, bitmap);
          setGradedTick((t) => t + 1);
        } catch (err) {
          setMessage(`No se pudo aplicar el color: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (!cancelled) setGrading(false);
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // usedKey resume usedIds y colorKey resume color: solo se recalcula si cambian las fotos o el color.
  }, [colorKey, usedKey, shownId]);

  // Miniaturas de los Looks (con su receta tal cual) a partir de la foto que se está mirando.
  const firstId = shownId;
  useEffect(() => {
    const e = firstId ? getImage(firstId) : undefined;
    if (!e) {
      setLookThumbs({});
      return;
    }
    let cancelled = false;
    void (async () => {
      const { lookThumbnail } = await import("./color/pipeline.ts");
      // Una copia chica de la foto: cada miniatura parte de ella y no de la copia de 1.920 px.
      const small = await createImageBitmap(e.preview, {
        resizeWidth: Math.max(1, Math.round((e.preview.width * 320) / Math.max(e.preview.width, e.preview.height))),
        resizeHeight: Math.max(1, Math.round((e.preview.height * 320) / Math.max(e.preview.width, e.preview.height))),
        resizeQuality: "high",
      });
      try {
        const next: Record<string, string> = {};
        for (const id of [null, ...LOOKS.map((l) => l.id)]) {
          if (cancelled) return;
          next[id ?? ""] = await lookThumbnail(small, id ? settingsFromLook(id) : null);
          setLookThumbs({ ...next });
        }
      } catch {
        /* sin miniaturas el selector sigue funcionando con los nombres */
      } finally {
        small.close();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [firstId]);

  const patchLayer = (id: string, patch: Partial<Layer>) =>
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const patchPhoto = (index: number, patch: Partial<Photo>) =>
    setPhotos((prev) => (prev[index] ? { ...prev, [index]: { ...prev[index]!, ...patch } } : prev));

  const removeSelected = useCallback(() => {
    if (selection?.kind === "layer") {
      setLayers((prev) => prev.filter((l) => l.id !== selection.id));
      setSelection(null);
    } else if (selection?.kind === "cell") {
      setPhotos((prev) => {
        const { [selection.index]: _removed, ...rest } = prev;
        return rest;
      });
    }
  }, [selection]);

  const moveSelected = (dir: 1 | -1) => {
    if (selection?.kind !== "layer") return;
    setLayers((prev) => {
      const i = prev.findIndex((l) => l.id === selection.id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = prev.slice();
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === "Delete" || e.key === "Backspace") removeSelected();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [removeSelected]);

  const selectedCellPhoto = selection?.kind === "cell" ? photos[selection.index] : undefined;
  const filledCells: FilledCell[] = cells.flatMap((cell, i) => (photos[i] ? [{ cell, photo: photos[i]! }] : []));
  const hasContent = filledCells.length > 0 || layers.length > 0;

  const run = async (mode: "download" | "share") => {
    setBusy(true);
    setMessage("");
    try {
      const slides = await exportSlides({
        layers,
        cells: filledCells,
        cellRadius: radius,
        preset,
        slideCount,
        background: BACKGROUND,
        color,
        credits,
      });
      if (mode === "share") {
        const shared = await shareSlides(slides);
        if (!shared) {
          await downloadSlides(slides);
          setMessage(`Este navegador no puede compartir archivos: se descargaron las ${slides.length} imágenes.`);
        }
      } else {
        await downloadSlides(slides);
        setMessage(`${slides.length} ${slides.length === 1 ? "imagen descargada" : "imágenes descargadas"}.`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const selectedLabel =
    selection?.kind === "cell" ? `Celda ${selection.index + 1}` : selection?.kind === "layer" ? "Foto libre" : null;
  const contextHint =
    selection?.kind === "cell"
      ? selectedCellPhoto
        ? "Arrastra la foto para encuadrarla y ajusta el zoom."
        : "Las fotos que añadas empiezan en esta celda."
      : selection?.kind === "layer"
        ? "Arrastra para mover; usa los tiradores para escalar y girar."
        : cells.length
          ? "Suelta fotos sobre el lienzo o añádelas: se colocan en orden en las celdas vacías."
          : "Suelta fotos sobre el lienzo o añádelas: quedan sueltas para moverlas, escalarlas y girarlas.";

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <Wordmark />
          <p className="tagline">Carruseles de Instagram que continúan de una diapositiva a la siguiente.</p>
        </div>
        <nav className="flow" aria-label="Pasos">
          <button type="button" className="flow-step" aria-current={step === "color" ? "step" : undefined} onClick={() => setStep("color")}>
            <span className="flow-num">1</span> Color
          </button>
          <button type="button" className="flow-step" aria-current={step === "carousel" ? "step" : undefined} onClick={() => setStep("carousel")}>
            <span className="flow-num">2</span> Carrusel
          </button>
        </nav>
        {step === "color" ? (
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={!usedIds.length} onClick={() => setStep("carousel")}>
              Siguiente: armar carrusel
            </button>
          </div>
        ) : (
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !hasContent}
            title={hasContent ? undefined : "Añade al menos una foto"}
            onClick={() => run("download")}
          >
            Descargar {slideCount} JPG
          </button>
          <button type="button" className="btn" disabled={busy || !hasContent} onClick={() => run("share")}>
            Compartir
          </button>
        </div>
        )}
      </header>

      {step === "color" ? (
        <ColorStep
          photoIds={usedIds}
          activeId={shownId}
          onActive={setActiveId}
          color={color}
          onColor={setColor}
          gradedKey={colorKey}
          thumbs={lookThumbs}
          grading={grading}
          onAddPhotos={() => document.getElementById("file")?.click()}
        />
      ) : (
      <>
      <main className="work">
        <div
          ref={wrapRef}
          className="stage-area"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const target = cellAt(e.clientX, e.clientY);
            void addFiles(e.dataTransfer.files, target >= 0 ? target : undefined);
          }}
        >
          <div
            className={`film${dragging ? " is-drop" : ""}`}
            style={
              {
                width: stageWidth + FILM_INSET * 2,
                paddingInline: FILM_INSET,
                paddingBlock: filmPadBlock,
                "--inset": `${FILM_INSET}px`,
              } as CSSProperties
            }
          >
            <FilmEdge side="top" preset={preset} slideCount={slideCount} canvasWidth={canvas.width} canvasHeight={canvas.height} slideWidthPx={stageWidth / slideCount} />
            <Stage
              ref={stageRef}
              className="stage"
              width={stageWidth}
              height={stageHeight}
              scaleX={viewScale}
              scaleY={viewScale}
              onMouseDown={(e) => e.target === e.target.getStage() && setSelection(null)}
            >
              <KLayer>
                <KRect x={0} y={0} width={canvas.width} height={canvas.height} fill={BACKGROUND} onMouseDown={() => setSelection(null)} />
                {cells.map((cell, i) => (
                  <CellNode
                    key={`${templateId}-${i}`}
                    cell={cell}
                    radius={radius}
                    photo={photos[i]}
                    colorKey={colorKey}
                    selected={selection?.kind === "cell" && selection.index === i}
                    viewScale={viewScale}
                    onSelect={() => setSelection({ kind: "cell", index: i })}
                    onPhotoChange={(patch) => patchPhoto(i, patch)}
                  />
                ))}
                {layers.map((l) => (
                  <LayerNode
                    key={l.id}
                    layer={l}
                    colorKey={colorKey}
                    selected={selection?.kind === "layer" && selection.id === l.id}
                    onSelect={() => setSelection({ kind: "layer", id: l.id })}
                    onChange={(patch) => patchLayer(l.id, patch)}
                  />
                ))}
              </KLayer>
              <KLayer listening={false}>
                {hasCredits(credits) && (
                  <Shape
                    sceneFunc={(ctx) =>
                      drawCredits(ctx._context, credits, PRESETS[preset].width, PRESETS[preset].height, slideCount, 0)
                    }
                  />
                )}
                {windows.slice(1).map((w) => (
                  <Group key={w.x}>
                    <Line points={[w.x, 0, w.x, canvas.height]} stroke={CANVAS.seamUnder} strokeWidth={4 / viewScale} />
                    <Line
                      points={[w.x, 0, w.x, canvas.height]}
                      stroke={CANVAS.seam}
                      strokeWidth={2 / viewScale}
                      dash={[7 / viewScale, 5 / viewScale]}
                    />
                  </Group>
                ))}
              </KLayer>
            </Stage>
            <FilmEdge side="bottom" preset={preset} slideCount={slideCount} canvasWidth={canvas.width} canvasHeight={canvas.height} slideWidthPx={stageWidth / slideCount} />
          </div>
        </div>

        <div className="context">
          <button type="button" className="btn" onClick={() => document.getElementById("file")?.click()}>
            Añadir fotos
          </button>
          {selectedLabel && <span className="context-tag">{selectedLabel}</span>}
          {(selection?.kind === "layer" || selectedCellPhoto) && (
            <button type="button" className="btn btn-quiet" onClick={removeSelected}>
              {selection?.kind === "cell" ? "Quitar foto" : "Eliminar"}
            </button>
          )}
          {selection?.kind === "layer" && (
            <>
              <button type="button" className="btn btn-quiet" title="Poner esta foto por delante de las demás" onClick={() => moveSelected(1)}>
                Adelante
              </button>
              <button type="button" className="btn btn-quiet" title="Poner esta foto por detrás de las demás" onClick={() => moveSelected(-1)}>
                Atrás
              </button>
            </>
          )}
          {selectedCellPhoto && selection?.kind === "cell" && (
            <Slider
              label="Zoom"
              min={1}
              max={MAX_CELL_ZOOM}
              step={0.01}
              value={selectedCellPhoto.zoom}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => patchPhoto(selection.index, { zoom: v })}
            />
          )}
          <p className="context-hint">{contextHint}</p>
        </div>
        <p className="status" role="status" aria-live="polite">
          {message}
        </p>
      </main>

      <aside className="side">
        <section className="group" aria-labelledby="g-format">
          <h2 className="eyebrow" id="g-format">
            Formato
          </h2>
          <FormatPicker value={preset} onChange={setPreset} />
          <div className="row">
            <span className="row-label">Diapositivas</span>
            <Stepper value={slideCount} min={1} max={MAX_SLIDES} onChange={setSlideCount} />
          </div>
        </section>
        <section className="group" aria-labelledby="g-template">
          <h2 className="eyebrow" id="g-template">
            Plantilla
          </h2>
          <TemplatePicker value={templateId} preset={preset} slideCount={slideCount} onChange={setTemplateId} />
        </section>
        <section className="group" aria-labelledby="g-credits">
          <h2 className="eyebrow" id="g-credits">
            Créditos
          </h2>
          <p className="context-hint">Salen en la última diapositiva. Deja vacío lo que no uses.</p>
          {CREDIT_FIELDS.map((f) => (
            <label key={f.key} className="field">
              <span className="field-label">{f.label}</span>
              <input
                type="text"
                value={credits[f.key]}
                placeholder={f.placeholder}
                maxLength={80}
                autoComplete="off"
                onChange={(e) => setCredits({ ...credits, [f.key]: e.target.value })}
              />
            </label>
          ))}
          <div className="row">
            <span className="row-label">Texto</span>
            <div className="segmented segmented-text segmented-2" role="group" aria-label="Color del texto">
              <button type="button" className="segment" aria-pressed={credits.tone === "light"} onClick={() => setCredits({ ...credits, tone: "light" })}>
                Claro
              </button>
              <button type="button" className="segment" aria-pressed={credits.tone === "dark"} onClick={() => setCredits({ ...credits, tone: "dark" })}>
                Oscuro
              </button>
            </div>
          </div>
        </section>
        <section className="group" aria-labelledby="g-color">
          <h2 className="eyebrow" id="g-color">
            Color
          </h2>
          <div className="row">
            <span className="row-label">{color ? LOOKS.find((l) => l.id === color.lookId)?.name : "Original"}</span>
            <button type="button" className="btn btn-quiet" onClick={() => setStep("color")}>
              Cambiar color
            </button>
          </div>
          {grading && <p className="context-hint">Aplicando color…</p>}
        </section>
        {template && (
          <section className="group" aria-labelledby="g-cells">
            <h2 className="eyebrow" id="g-cells">
              Celdas
            </h2>
            <Slider label="Espacio" min={0} max={80} value={gap} format={(v) => `${v} px`} onChange={setGap} />
            <Slider label="Esquinas" min={0} max={120} value={radius} format={(v) => `${v} px`} onChange={setRadius} />
          </section>
        )}
        <p className="privacy">Las fotos no salen de este dispositivo: todo se procesa en tu navegador.</p>
      </aside>
      </>
      )}

      <input
        type="file"
        accept="image/*"
        multiple
        hidden
        id="file"
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files, selection?.kind === "cell" ? selection.index : undefined);
          e.target.value = "";
        }}
      />
    </div>
  );
}
