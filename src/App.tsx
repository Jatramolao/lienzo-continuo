import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Group, Image as KImage, Layer as KLayer, Line, Rect as KRect, Shape, Stage, Text, Transformer } from "react-konva";
import type Konva from "konva";
import {
  MAX_CELL_ZOOM,
  PRESETS,
  canvasSize,
  focusFromOffset,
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
import { addPhotos, distribute, loosenPhoto, movePhoto, placedIndexes, removePhoto, spareIndexes, spreadLayers, type Arrangement, type Slot } from "./arrange.ts";
import { PhotoBoard, type PhotoBoardProps } from "./PhotoBoard.tsx";
import { ColorStep } from "./ColorStep.tsx";
import { CREDIT_FIELDS, EMPTY_CREDITS, drawCredits, hasCredits, parseCredits, type Credits } from "./credits.ts";
import { FilmEdge, Fold, FormatPicker, Slider, Stepper, TemplatePicker, Wordmark, useCompactLandscape, useIsPhone } from "./ui.tsx";
import { BACKGROUND, CANVAS, CellNode, LayerNode } from "./stageNodes.tsx";
import { PhoneColor } from "./phone/PhoneColor.tsx";
import { PhoneCarousel } from "./phone/PhoneCarousel.tsx";

/** Margen lateral de la tira de película alrededor del lienzo, en px de pantalla. */
const FILM_INSET = 12;
/** Margen superior e inferior de la tira (donde van las perforaciones y la impresión de borde). */
const FILM_PAD = 34;
const FILM_PAD_COMPACT = 20;
const MAX_SLIDES = 20;

type Selection = { kind: "layer"; id: string } | { kind: "cell"; index: number } | null;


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

const creditSummary = (n: number) => (n === 0 ? "Sin créditos" : n === 1 ? "1 crédito" : `${n} créditos`);

const CREDITS_KEY = "lienzo:creditos:v1";
function loadCredits(): Credits {
  try {
    const v = localStorage.getItem(CREDITS_KEY);
    return v ? parseCredits(JSON.parse(v)) : EMPTY_CREDITS;
  } catch {
    return EMPTY_CREDITS;
  }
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
  /** Sección abierta del panel lateral de escritorio: una a la vez, para no tener que desplazarse. */
  type FoldId = "design" | "photos" | "adjust" | "text" | "color";
  const [openFold, setOpenFold] = useState<FoldId | null>("design");
  const toggleFold = (id: FoldId) => {
    setPicked(null);
    setOpenFold((cur) => (cur === id ? null : id));
  };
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
  const phone = useIsPhone();
  /** Estado del reparto al día, para lo que termina después de un `await`. */
  const arrangeRef = useRef<Arrangement>({ photos, layers });
  arrangeRef.current = { photos, layers };
  const arrange = (next: Arrangement) => {
    arrangeRef.current = next;
    setPhotos(next.photos);
    setLayers(next.layers);
  };
  /** Foto elegida en el panel Fotos, a la espera de que se toque su nuevo lugar. */
  const [picked, setPicked] = useState<Slot | null>(null);
  /** Celda que pidió abrir el selector de archivos. */
  const pickCell = useRef<number | undefined>(undefined);
  /** Foto de ejemplo, ya reducida: solo alimenta las miniaturas de los Looks mientras no hay fotos. */
  const [sample, setSample] = useState<ImageBitmap | null>(null);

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
  }, [step, phone]);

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

  /** Reparte archivos: empieza en `startCell` y rellena las celdas vacías; el resto queda sin ubicar. Sin celdas, van sueltas. */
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
      const now = arrangeRef.current;
      const sources = loaded.map((f) => ({ imageId: f.id, naturalWidth: f.naturalWidth, naturalHeight: f.naturalHeight }));
      // Las imágenes pasan a ser del estado: desde aquí se liberan cuando nadie las referencia.
      claimImages(loaded.map((f) => f.id));
      // En el teléfono, elegir una foto abre su edición: añadir fotos no debe abrirla sola.
      if (cells.length) {
        const { photos: next, last } = addPhotos(now.photos, cells.length, sources, startCell);
        arrange({ ...now, photos: next });
        if (!phone && last >= 0) setSelection({ kind: "cell", index: last });
      } else {
        const added = spreadLayers(sources, now.layers, windows, () => crypto.randomUUID());
        arrange({ ...now, layers: [...now.layers, ...added] });
        if (!phone) setSelection({ kind: "layer", id: added[added.length - 1]!.id });
      }
      discardImages(loaded.map((f) => f.id)); // no-op si todas se usaron; cubre cualquier resto sin dueño
    },
    [windows, cells, phone],
  );

  // Foto de ejemplo para las miniaturas de los Looks antes de que se suba la primera foto.
  // No entra al carrusel ni se muestra en grande: solo se ve dentro de cada Look.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}ejemplo.jpg`);
        if (!res.ok) return;
        const bmp = await createImageBitmap(await res.blob());
        if (cancelled) bmp.close();
        else setSample(bmp);
      } catch {
        /* sin ejemplo, los Looks se muestran solo con su nombre hasta que haya una foto */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

  // Miniaturas de los Looks (con su receta tal cual) a partir de la foto que se está mirando,
  // o de la foto de ejemplo mientras no hay ninguna.
  const firstId = shownId;
  useEffect(() => {
    const source = (firstId ? getImage(firstId)?.preview : undefined) ?? sample;
    if (!source) {
      setLookThumbs({});
      return;
    }
    let cancelled = false;
    void (async () => {
      const { lookThumbnail } = await import("./color/pipeline.ts");
      // Una copia chica de la foto: cada miniatura parte de ella y no de la copia de 1.920 px.
      const side = Math.max(source.width, source.height);
      const small = await createImageBitmap(source, {
        resizeWidth: Math.max(1, Math.round((source.width * 320) / side)),
        resizeHeight: Math.max(1, Math.round((source.height * 320) / side)),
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
  }, [firstId, sample]);

  const patchLayer = (id: string, patch: Partial<Layer>) =>
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const patchPhoto = (index: number, patch: Partial<Photo>) =>
    setPhotos((prev) => (prev[index] ? { ...prev, [index]: { ...prev[index]!, ...patch } } : prev));

  const removeSelected = useCallback(() => {
    if (selection?.kind === "layer") {
      setLayers((prev) => prev.filter((l) => l.id !== selection.id));
      setSelection(null);
    } else if (selection?.kind === "cell") {
      setPhotos((prev) => removePhoto(prev, selection.index, cells.length));
    }
  }, [selection, cells.length]);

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
  const emptyCells = cells.filter((_, i) => !photos[i]).length;
  const filledCells: FilledCell[] = cells.flatMap((cell, i) => (photos[i] ? [{ cell, photo: photos[i]! }] : []));
  const spareCount = spareIndexes(photos, cells.length).length;
  const spareWarning = spareCount
    ? `${spareCount} ${spareCount === 1 ? "foto sin ubicar no sale" : "fotos sin ubicar no salen"} en el carrusel.`
    : "";
  const hasContent = filledCells.length > 0 || layers.length > 0;

  const makeSlides = () =>
    exportSlides({
      layers,
      cells: filledCells,
      cellRadius: radius,
      preset,
      slideCount,
      background: BACKGROUND,
      color,
      credits,
    });

  const run = async (mode: "download" | "share") => {
    setBusy(true);
    setMessage("");
    try {
      const slides = await makeSlides();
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

  const fileInput = (
      <input
      type="file"
      accept="image/*"
      multiple
      hidden
      id="file"
      onChange={(e) => {
        if (e.target.files) void addFiles(e.target.files, pickCell.current ?? (selection?.kind === "cell" ? selection.index : undefined));
        e.target.value = "";
      }}
    />
  );
  const pickFiles = (cell?: number) => {
    pickCell.current = cell;
    document.getElementById("file")?.click();
  };

  const newId = () => crypto.randomUUID();
  const board: PhotoBoardProps = {
    photos,
    layers,
    cellCount: cells.length,
    colored: color !== null,
    picked,
    onPicked: (slot) => {
      // Una sola foto activa: si no, Suprimir borraría la del lienzo y no la elegida aquí.
      if (slot) setSelection(null);
      setPicked(slot);
    },
    onMove: (from, to) => {
      // La selección apunta a una posición: tras mover, sería la de otra foto.
      setSelection(null);
      arrange(movePhoto(arrangeRef.current, from, to, cells.length));
    },
    onLoosen: (index) => {
      setSelection(null);
      arrange(loosenPhoto(arrangeRef.current, index, cells.length, windows, newId));
    },
    onRemove: (slot) => {
      setSelection(null);
      const now = arrangeRef.current;
      arrange(
        slot.kind === "cell"
          ? { ...now, photos: removePhoto(now.photos, slot.index, cells.length) }
          : { ...now, layers: now.layers.filter((l) => l.id !== slot.id) },
      );
    },
    onDistribute: () => {
      setSelection(null);
      arrange(distribute(arrangeRef.current, cells.length, windows, newId));
    },
    onAdd: pickFiles,
  };
  /** En escritorio: hay una foto elegida en el panel Fotos y el próximo clic en el lienzo la ubica. */
  const placing = picked !== null && openFold === "photos";
  const placePicked = (cell: number) => {
    if (picked) board.onMove(picked, cell);
    setPicked(null);
  };

  if (phone) {
    return (
      <>
        {step === "color" ? (
          <PhoneColor
            photoIds={usedIds}
            activeId={shownId}
            onActive={setActiveId}
            color={color}
            onColor={setColor}
            gradedKey={colorKey}
            thumbs={lookThumbs}
            grading={grading}
            message={message}
            onAddPhotos={() => pickFiles()}
            onNext={() => {
              setSelection(null);
              setStep("carousel");
            }}
          />
        ) : (
          <PhoneCarousel
            preset={preset}
            onPreset={setPreset}
            slideCount={slideCount}
            onSlideCount={setSlideCount}
            templateId={templateId}
            onTemplate={setTemplateId}
            gap={gap}
            onGap={setGap}
            radius={radius}
            onRadius={setRadius}
            cells={cells}
            photos={photos}
            layers={layers}
            selection={selection}
            onSelection={setSelection}
            colorKey={colorKey}
            colorName={color ? (LOOKS.find((l) => l.id === color.lookId)?.name ?? "Look") : "Original"}
            grading={grading}
            credits={credits}
            onCredits={setCredits}
            onPatchPhoto={patchPhoto}
            onPatchLayer={patchLayer}
            onRemove={removeSelected}
            onMove={moveSelected}
            board={board}
            onPickFiles={() => pickFiles()}
            onBack={() => {
              setSelection(null);
              setStep("color");
            }}
            makeSlides={makeSlides}
            canExport={hasContent}
            message={message}
          />
        )}
        {fileInput}
      </>
    );
  }

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <Wordmark />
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
          onAddPhotos={() => pickFiles()}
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
                    onSelect={() => {
                      // Con una foto elegida en el panel Fotos, el clic dice dónde va.
                      if (placing) placePicked(i);
                      else setSelection({ kind: "cell", index: i });
                    }}
                    onPhotoChange={(patch) => patchPhoto(i, patch)}
                  />
                ))}
                {layers.map((l) => (
                  <LayerNode
                    key={l.id}
                    layer={l}
                    colorKey={colorKey}
                    selected={selection?.kind === "layer" && selection.id === l.id}
                    onSelect={() => {
                      if (!placing) return setSelection({ kind: "layer", id: l.id });
                      // Una foto suelta no debe impedir elegir la celda que tapa.
                      const at = stageRef.current?.getPointerPosition();
                      const i = at ? cells.findIndex((c) => pointInPolygon(c.points, at.x / viewScale, at.y / viewScale)) : -1;
                      if (i >= 0) placePicked(i);
                    }}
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
          <button type="button" className="btn" onClick={() => pickFiles()}>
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
        <Fold
          id="design"
          title="Diseño"
          summary={`${template?.name ?? "Libre"} · ${slideCount} diap.`}
          open={openFold === "design"}
          onToggle={() => toggleFold("design")}
        >
          <div className="row">
            <span className="row-label">Diapositivas</span>
            <Stepper value={slideCount} min={1} max={MAX_SLIDES} onChange={setSlideCount} />
          </div>
          {emptyCells > 0 && (
            <p className="context-hint fold-warn">
              {cells.length - emptyCells} de {cells.length} celdas con foto. Las vacías salen en blanco.
            </p>
          )}
          {spareCount > 0 && (
            <p className="context-hint fold-warn">
              {spareWarning}{" "}
              <button type="button" className="link-button" onClick={() => setOpenFold("photos")}>
                Ver en Fotos
              </button>
            </p>
          )}
          <TemplatePicker value={templateId} preset={preset} slideCount={slideCount} onChange={setTemplateId} />
        </Fold>
        <Fold
          id="photos"
          title="Fotos"
          summary={spareCount ? `${spareCount} sin ubicar` : `${placedIndexes(photos, cells.length).length + layers.length}`}
          open={openFold === "photos"}
          onToggle={() => toggleFold("photos")}
        >
          <PhotoBoard variant="desktop" {...board} />
        </Fold>
        <Fold
          id="adjust"
          title="Ajustes"
          summary={template ? `${PRESETS[preset].ratio} · ${gap} px` : PRESETS[preset].ratio}
          open={openFold === "adjust"}
          onToggle={() => toggleFold("adjust")}
        >
          <FormatPicker value={preset} onChange={setPreset} />
          {template && (
            <>
              <Slider label="Espacio" min={0} max={80} value={gap} format={(v) => `${v} px`} onChange={setGap} />
              <Slider label="Esquinas" min={0} max={120} value={radius} format={(v) => `${v} px`} onChange={setRadius} />
            </>
          )}
        </Fold>
        <Fold
          id="text"
          title="Texto"
          summary={creditSummary(CREDIT_FIELDS.filter((f) => credits[f.key].trim()).length)}
          open={openFold === "text"}
          onToggle={() => toggleFold("text")}
        >
          <p className="context-hint">Créditos en la última diapositiva. Deja vacío lo que no uses.</p>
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
        </Fold>
        <Fold
          id="color"
          title="Color"
          summary={color ? LOOKS.find((l) => l.id === color.lookId)?.name : "Original"}
          open={openFold === "color"}
          onToggle={() => toggleFold("color")}
        >
          <div className="row">
            <span className="row-label">{color ? LOOKS.find((l) => l.id === color.lookId)?.name : "Original"}</span>
            <button type="button" className="btn btn-quiet" onClick={() => setStep("color")}>
              Cambiar color
            </button>
          </div>
          {grading && <p className="context-hint">Aplicando color…</p>}
        </Fold>
        <p className="privacy">Las fotos no salen de este dispositivo: todo se procesa en tu navegador.</p>
      </aside>
      </>
      )}

      {fileInput}
    </div>
  );
}
