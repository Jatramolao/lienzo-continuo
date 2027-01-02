import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PRESETS, sliceWindows, type Layer, type Photo, type PresetId } from "./geometry.ts";
import { TEMPLATES, templateCells } from "./templates.ts";
import { exportSlides, type ExportFactor, type FilledCell } from "./export.ts";
import { claimImages, discardImages, getImage, importImage, retainOnly, setGraded } from "./images.ts";
import { LOOKS } from "./color/looks.ts";
import { parseSettings, settingsFromLook, settingsKey, type ColorSettings } from "./color/settings.ts";
import { addPhotos, distribute, loosenPhoto, movePhoto, nextEmpty, removePhoto, spreadLayers, withoutImage, type Arrangement, type Slot } from "./arrange.ts";
import type { PhotoBoardProps } from "./PhotoBoard.tsx";
import { EMPTY_CREDITS, parseCredits, type Credits } from "./credits.ts";
import { useIsPhone } from "./ui.tsx";
import type { Notice } from "./phone/parts.tsx";
import { useBack } from "./phone/useBack.ts";
import { BACKGROUND } from "./stageNodes.tsx";
import { PhoneColor } from "./phone/PhoneColor.tsx";
import { PhoneCarousel } from "./phone/PhoneCarousel.tsx";
import { DesktopCarousel } from "./desktop/DesktopCarousel.tsx";
import { DesktopColor } from "./desktop/DesktopColor.tsx";
import { Shell, type Step } from "./desktop/Shell.tsx";

const MAX_SLIDES = 20;
/** Cuánto queda a mano "Deshacer" tras quitar una foto en el teléfono. */
const UNDO_MS = 7000;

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
  const [message, setMessage] = useState("");
  const [importing, setImporting] = useState(false);
  /** Tandas de fotos abriéndose: se pueden cruzar, y la primera en terminar no cierra las demás. */
  const imports = useRef({ running: 0, failed: [] as string[] });
  /** Ventana de exportar. */
  const [exporting, setExporting] = useState(false);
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
  const phone = useIsPhone();
  /** Estado del reparto al día, para lo que termina después de un `await`. */
  const arrangeRef = useRef<Arrangement>({ photos, layers });
  arrangeRef.current = { photos, layers };
  const arrange = (next: Arrangement) => {
    arrangeRef.current = next;
    setPhotos(next.photos);
    setLayers(next.layers);
  };
  // Al girar una tablet se puede pasar a la interfaz de teléfono: la ventana no debe reaparecer al volver.
  useEffect(() => {
    if (phone) setExporting(false);
  }, [phone]);
  /** Foto elegida en el panel Fotos, a la espera de que se toque su nuevo lugar. */
  const [picked, setPicked] = useState<Slot | null>(null);
  /** Celda que pidió abrir el selector de archivos. */
  const pickCell = useRef<number | undefined>(undefined);
  /** Foto de ejemplo, ya reducida: solo alimenta las miniaturas de los Looks mientras no hay fotos. */
  const [sample, setSample] = useState<ImageBitmap | null>(null);

  const windows = useMemo(() => sliceWindows(preset, slideCount), [preset, slideCount]);
  const template = TEMPLATES.find((t) => t.id === templateId);
  const cells = useMemo(
    () =>
      template
        ? templateCells(template, { slideWidth: PRESETS[preset].width, slideHeight: PRESETS[preset].height, slideCount }, gap)
        : [],
    [template, preset, slideCount, gap],
  );

  // Si la plantilla cambia y la celda seleccionada ya no existe, se deselecciona.
  useEffect(() => {
    setSelection((s) => (s?.kind === "cell" && s.index >= cells.length ? null : s));
  }, [cells.length]);

  /** Plantilla y diapositivas al día: se pueden cambiar mientras se abren las fotos. */
  const spaceRef = useRef({ cells, windows });
  spaceRef.current = { cells, windows };

  /**
   * Reparte archivos: empieza en `startCell` y rellena las celdas vacías; el resto queda sin ubicar.
   * Cada foto aparece apenas se abre. Sin celdas van sueltas, y ahí se espera a tenerlas todas: su
   * tamaño depende de cuántas comparten la diapositiva.
   */
  const addFiles = useCallback(
    async (files: FileList | File[], startCell?: number) => {
      // Se abren de una en una: en todo momento hay como mucho un original decodificado.
      const candidates = Array.from(files).filter((f) => f.type.startsWith("image/"));
      if (!candidates.length) return;
      type Imported = Awaited<ReturnType<typeof importImage>>;
      const waiting: Imported[] = [];
      let first = true;
      const place = (loaded: Imported[]) => {
        // Estado actual, no el de cuando empezó la importación: la persona pudo editar mientras tanto.
        const now = arrangeRef.current;
        const { cells, windows } = spaceRef.current;
        const sources = loaded.map((f) => ({ imageId: f.id, naturalWidth: f.naturalWidth, naturalHeight: f.naturalHeight }));
        // Las imágenes pasan a ser del estado: desde aquí se liberan cuando nadie las referencia.
        claimImages(loaded.map((f) => f.id));
        // Elegir una foto abre su edición: añadir fotos no debe abrirla sola.
        if (cells.length) {
          // Solo la primera reemplaza a la que hubiera en `startCell`; las demás siguen en los espacios vacíos.
          const at = first ? startCell : nextEmpty(now.photos, cells.length, startCell);
          arrange({ ...now, photos: addPhotos(now.photos, cells.length, sources, at).photos });
        } else {
          const added = spreadLayers(sources, now.layers, windows, () => crypto.randomUUID());
          arrange({ ...now, layers: [...now.layers, ...added] });
        }
        first = false;
        discardImages(loaded.map((f) => f.id)); // no-op si todas se usaron; cubre cualquier resto sin dueño
      };
      const batches = imports.current;
      batches.running++;
      setImporting(true);
      for (const [i, file] of candidates.entries()) {
        if (candidates.length > 1) setMessage(`Abriendo fotos… ${i + 1} de ${candidates.length}`);
        try {
          const opened = await importImage(file);
          if (spaceRef.current.cells.length) place([opened]);
          else waiting.push(opened);
        } catch {
          batches.failed.push(file.name);
        }
      }
      if (waiting.length) place(waiting);
      batches.running--;
      if (!batches.running) {
        const failed = batches.failed.splice(0);
        setImporting(false);
        setMessage(
          failed.length
            ? `No se pudo abrir ${failed.length === 1 ? "esta foto" : "estas fotos"}: ${failed.join(", ")}. Prueba con JPG, PNG o WebP.`
            : "",
        );
      }
    },
    [],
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

  /** Lo último que se quitó en el teléfono, para devolverlo tal como estaba; `shown` es la foto que se miraba en Color. */
  const [undo, setUndo] = useState<{ before: Arrangement; after: Arrangement; shown: string | undefined } | null>(null);
  // Vale hasta el siguiente cambio: devolver una copia más vieja borraría lo hecho después.
  const canUndo = undo !== null && undo.after.photos === photos && undo.after.layers === layers;
  useEffect(() => {
    if (!undo) return;
    if (!canUndo) return setUndo(null);
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo, canUndo]);

  // Libera la memoria de las fotos que ya no están en ninguna celda ni capa, ni se pueden devolver.
  // Cuenta también el reparto al día: entre que se dibuja y corre este efecto puede entrar otra foto,
  // y sin eso se liberaba recién llegada.
  useEffect(() => {
    const kept = [arrangeRef.current, { photos, layers }, ...(canUndo ? [undo.before] : [])];
    retainOnly(new Set(kept.flatMap((a) => [...Object.values(a.photos), ...a.layers].map((x) => x.imageId))));
  }, [photos, layers, canUndo]);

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
  const wantedKey = useRef(colorKey);
  wantedKey.current = colorKey;
  /** La copia que se está calculando. Si entra otra foto mientras tanto, se espera en vez de repetirla. */
  const running = useRef<{ id: string; key: string; job: Promise<void> } | null>(null);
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
        if (running.current?.id === id && running.current.key === colorKey) {
          await running.current.job;
          continue;
        }
        const e = getImage(id);
        if (!e) continue;
        const job = gradeImage(e.preview, color).then(
          (bitmap) => {
            // Sirve mientras se siga pidiendo el mismo color, aunque ya haya empezado otra vuelta.
            if (wantedKey.current !== colorKey) return bitmap.close();
            setGraded(id, colorKey, bitmap);
            setGradedTick((t) => t + 1);
          },
          (err: unknown) => {
            if (wantedKey.current === colorKey) setMessage(`No se pudo aplicar el color: ${err instanceof Error ? err.message : String(err)}`);
          },
        );
        running.current = { id, key: colorKey, job };
        await job;
        if (running.current?.job === job) running.current = null;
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

  /** Quita fotos del carrusel; en el teléfono, donde un toque se escapa, queda a mano "Deshacer". */
  const remove = (after: Arrangement) => {
    const before = arrangeRef.current;
    if (after.photos === before.photos && after.layers === before.layers) return;
    if (phone) setUndo({ before, after, shown: shownId });
    arrange(after);
  };
  const without = (now: Arrangement, slot: Slot): Arrangement =>
    slot.kind === "layer"
      ? { ...now, layers: now.layers.filter((l) => l.id !== slot.id) }
      : now.photos[slot.index]
        ? { ...now, photos: removePhoto(now.photos, slot.index, cells.length) }
        : now;

  const removeSelected = () => {
    // Nunca hay dos a la vez: elegir una foto para moverla deselecciona la del lienzo.
    const slot = selection ?? picked;
    setSelection(null);
    setPicked(null);
    if (slot) remove(without(arrangeRef.current, slot));
  };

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
      // En un deslizador la tecla no escribe nada: ahí también quita la foto.
      if (e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && e.target.type !== "range")) return;
      if (e.key === "Delete" || e.key === "Backspace") removeSelected();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection, picked, cells.length, phone]);

  // En el teléfono, Atrás cierra lo que esté abierto y luego vuelve a Color; recién ahí sale.
  const working = selection !== null || picked !== null;
  useBack(
    phone && step === "carousel"
      ? [
          () => setStep("color"),
          ...(exporting || working ? [() => (setSelection(null), setPicked(null), setExporting(false))] : []),
        ]
      : [],
  );
  // Nada se guarda: recargar sin querer (tirar hacia abajo, por ejemplo) perdería todo.
  const atRisk = phone && usedIds.length > 0;
  useEffect(() => {
    if (!atRisk) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [atRisk]);

  const filledCells: FilledCell[] = cells.flatMap((cell, i) => (photos[i] ? [{ cell, photo: photos[i]! }] : []));
  const hasContent = filledCells.length > 0 || layers.length > 0;

  const makeSlides = (factor: ExportFactor, signal?: AbortSignal, onProgress?: (done: number) => void) =>
    exportSlides({
      layers,
      cells: filledCells,
      cellRadius: radius,
      preset,
      slideCount,
      background: BACKGROUND,
      color,
      credits,
      factor,
      signal,
      onProgress,
    });

  const fileInput = (
      <input
      type="file"
      accept="image/*"
      multiple
      hidden
      id="file"
      onChange={(e) => {
        if (e.target.files) void addFiles(e.target.files, pickCell.current);
        pickCell.current = undefined;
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
      remove(without(arrangeRef.current, slot));
    },
    onDistribute: () => {
      setSelection(null);
      arrange(distribute(arrangeRef.current, cells.length, windows, newId));
    },
    onAdd: pickFiles,
  };
  const colorName = color ? (LOOKS.find((l) => l.id === color.lookId)?.name ?? "Look") : "Original";

  if (phone) {
    // Deshacer va primero: dura unos segundos, y los demás avisos siguen ahí después.
    const notice: Notice | null = canUndo
      ? {
          text: "Foto quitada",
          action: {
            label: "Deshacer",
            onClick: () => {
              // Lo elegido es una posición: al volver atrás sería la de otra foto.
              setSelection(null);
              setPicked(null);
              setActiveId(undo.shown);
              arrange(undo.before);
            },
          },
        }
      : message
        ? { text: message, onDismiss: importing ? undefined : () => setMessage("") }
        : null;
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
            importing={importing}
            notice={notice}
            onAddPhotos={() => pickFiles()}
            onRemovePhoto={(id) => {
              // Se sigue mirando la que estaba al lado, no la primera.
              const i = usedIds.indexOf(id);
              setActiveId(usedIds[i + 1] ?? usedIds[i - 1]);
              remove(withoutImage(arrangeRef.current, id, cells.length));
            }}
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
            onSelection={(slot) => {
              if (slot) setPicked(null);
              setSelection(slot);
            }}
            colorKey={colorKey}
            colorName={colorName}
            grading={grading}
            credits={credits}
            onCredits={setCredits}
            onPatchPhoto={patchPhoto}
            onPatchLayer={patchLayer}
            onRemove={removeSelected}
            onMove={moveSelected}
            board={board}
            onBack={() => {
              setSelection(null);
              setPicked(null);
              setStep("color");
            }}
            exporting={exporting}
            onExporting={setExporting}
            makeSlides={makeSlides}
            canExport={hasContent && !importing}
            notice={notice}
          />
        )}
        {fileInput}
      </>
    );
  }

  const goTo = (to: Step) => {
    setSelection(null);
    setPicked(null);
    setStep(to);
  };
  return (
    <>
      <Shell
        step={step}
        onStep={goTo}
        onAddPhotos={() => pickFiles()}
        message={message}
        onDismiss={importing ? undefined : () => setMessage("")}
        onFiles={exporting ? undefined : (files) => void addFiles(files)}
        action={
          step === "color" ? (
            <button type="button" className="dk-btn dk-btn-primary" disabled={!usedIds.length} onClick={() => goTo("carousel")}>
              Armar el carrusel
            </button>
          ) : (
            <button
              type="button"
              className="dk-btn dk-btn-primary"
              disabled={!hasContent || importing}
              title={importing ? "Espera a que se abran todas las fotos" : hasContent ? undefined : "Añade al menos una foto"}
              onClick={() => setExporting(true)}
            >
              Exportar {slideCount} JPG
            </button>
          )
        }
      >
        {step === "color" ? (
          <DesktopColor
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
          <DesktopCarousel
            settings={{
              preset,
              onPreset: setPreset,
              slideCount,
              templateId,
              onTemplate: setTemplateId,
              gap,
              onGap: setGap,
              radius,
              onRadius: setRadius,
              credits,
              onCredits: setCredits,
            }}
            onSlideCount={setSlideCount}
            maxSlides={MAX_SLIDES}
            cells={cells}
            photos={photos}
            layers={layers}
            selection={selection}
            onSelection={setSelection}
            colorKey={colorKey}
            colorName={colorName}
            grading={grading}
            board={board}
            onPatchPhoto={patchPhoto}
            onPatchLayer={patchLayer}
            onRemove={removeSelected}
            onOrder={moveSelected}
            onFiles={(files, cell) => void addFiles(files, cell)}
            exporting={exporting}
            onExporting={setExporting}
            makeSlides={makeSlides}
          />
        )}
      </Shell>
      {fileInput}
    </>
  );
}
