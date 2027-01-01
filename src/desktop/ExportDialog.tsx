import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { HI_RES_NOTE, downloadSlides, exportSize, shareSlides, type ExportFactor, type ExportedSlide } from "../export.ts";
import type { PresetId } from "../geometry.ts";
import { zipFiles } from "../zip.ts";
import "./export.css";

const ZIP_NAME: Record<ExportFactor, string> = { 1: "gafu_carrusel.zip", 2: "gafu_carrusel_alta.zip" };

/** Hasta cuántas diapositivas se reparten el ancho; con más, la tira se desplaza y la última asoma cortada. */
const FIT: Record<PresetId, { slides: number; peek: number; minWidth: number }> = {
  portrait: { slides: 4, peek: 3.4, minWidth: 200 },
  square: { slides: 4, peek: 3.4, minWidth: 240 },
  landscape: { slides: 3, peek: 2.4, minWidth: 340 },
};

type Status = { kind: "work" | "done" | "error"; text: string } | null;

const images = (n: number) => `${n} ${n === 1 ? "imagen" : "imágenes"}`;
const isAbort = (err: unknown) => err instanceof DOMException && err.name === "AbortError";

function canShareFiles(files: File[]): boolean {
  return typeof navigator.share === "function" && !!navigator.canShare?.({ files });
}

async function zipSlides(slides: ExportedSlide[], filename: string): Promise<ExportedSlide> {
  const files = await Promise.all(slides.map(async (s) => ({ name: s.filename, data: new Uint8Array(await s.blob.arrayBuffer()) })));
  return { blob: new Blob([zipFiles(files)], { type: "application/zip" }), filename };
}

/** Las diapositivas terminadas, a la vista y listas para descargar. Se monta al abrirse. */
export function ExportDialog(props: {
  makeSlides: (factor: ExportFactor, signal?: AbortSignal) => Promise<ExportedSlide[]>;
  slideCount: number;
  preset: PresetId;
  warnings: { text: string; action?: { label: string; onClick: () => void } }[];
  onClose: () => void;
}) {
  const { makeSlides, slideCount, preset, warnings, onClose } = props;
  const [factor, setFactor] = useState<ExportFactor>(1);
  /** Lo ya preparado en cada tamaño: volver a uno no lo prepara de nuevo. */
  const [sets, setSets] = useState<Partial<Record<ExportFactor, ExportedSlide[]>>>({});
  /** La tira siempre muestra las de 1080: se ven iguales y ocupan cuatro veces menos memoria. */
  const [urls, setUrls] = useState<string[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const pressedOutside = useRef(false);

  // En la limpieza del layout effect el diálogo sigue en la página: cerrarlo ahí devuelve el foco
  // al botón que lo abrió.
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    // El foco espera en el diálogo mismo, no en "Cerrar", hasta que haya algo que descargar.
    dialog.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  // Se preparan al abrir: así "Compartir" abre el menú en el mismo clic (el navegador lo rechaza
  // si pasa demasiado tiempo entre el clic y la llamada). La alta resolución, solo si se elige, y
  // después de las de 1080: así la tira aparece pronto y nunca se preparan las dos a la vez.
  const next: ExportFactor | null = !sets[1] ? 1 : factor === 2 && !sets[2] ? 2 : null;
  useEffect(() => {
    if (!next) return;
    const abort = new AbortController();
    makeSlides(next, abort.signal).then(
      (made) => !abort.signal.aborted && setSets((cur) => ({ ...cur, [next]: made })),
      (err: unknown) => !abort.signal.aborted && setFailure(err instanceof Error ? err.message : String(err)),
    );
    return () => abort.abort();
    // Una vez por tamaño, y otra si la persona reintenta.
  }, [next, attempt]);

  const slides = sets[factor];
  const preview = sets[1];
  useEffect(() => {
    if (!preview) return;
    const made = preview.map((s) => URL.createObjectURL(s.blob));
    setUrls(made);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [preview]);

  useLayoutEffect(() => {
    const at = document.activeElement;
    if (slides && (at === dialogRef.current || at === document.body)) primaryRef.current?.focus({ preventScroll: true });
  }, [slides]);

  // La rueda vertical recorre la tira. React registra `wheel` como pasivo y no deja frenar la página.
  useEffect(() => {
    const el = stripRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const before = el.scrollLeft;
      el.scrollLeft += e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 32 : e.deltaY;
      if (el.scrollLeft !== before) e.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Antes de tenerlas se pregunta con un archivo de muestra, para que el botón no aparezca de golpe.
  const shareable = useMemo(
    () =>
      canShareFiles(
        slides
          ? slides.map((s) => new File([s.blob], s.filename, { type: s.blob.type }))
          : [new File([new Uint8Array(1)], "gafu_01.jpg", { type: "image/jpeg" })],
      ),
    [slides],
  );

  /** Mientras trabaja, los botones se marcan con aria-disabled: con `disabled` perderían el foco. */
  const run = async (working: string, failed: string, action: (slides: ExportedSlide[]) => Promise<string>) => {
    if (!slides || busy) return;
    setBusy(true);
    setStatus({ kind: "work", text: working });
    try {
      setStatus({ kind: "done", text: await action(slides) });
    } catch (err) {
      setStatus(isAbort(err) ? null : { kind: "error", text: failed });
    } finally {
      setBusy(false);
    }
  };
  const download = () =>
    run("Descargando…", "No se pudieron descargar las imágenes. Inténtalo de nuevo.", async (s) => {
      await downloadSlides(s);
      return `${images(s.length)} ${s.length === 1 ? "descargada" : "descargadas"}`;
    });
  const downloadZip = () =>
    run("Armando el .zip…", "No se pudo armar el .zip. Descarga los JPG por separado.", async (s) => {
      await downloadSlides([await zipSlides(s, ZIP_NAME[factor])]);
      return `${images(s.length)} en ${ZIP_NAME[factor]}`;
    });
  const share = () =>
    run("Abriendo el menú para compartir…", "El navegador no pudo compartir las imágenes. Descárgalas.", async (s) => {
      if (!(await shareSlides(s))) throw new Error("sin soporte para compartir archivos");
      return `${images(s.length)} ${s.length === 1 ? "compartida" : "compartidas"}`;
    });

  const retry = () => {
    setFailure(null);
    setAttempt((n) => n + 1);
    dialogRef.current?.focus({ preventScroll: true });
  };

  const pickFactor = (f: ExportFactor) => {
    if (busy || f === factor) return;
    setFactor(f);
    setStatus(null);
    // Si había fallado, cambiar de tamaño también reintenta.
    if (failure) setAttempt((n) => n + 1);
    setFailure(null);
  };

  const size = exportSize(preset, factor);
  const fit = FIT[preset];
  const single = slideCount === 1;
  const scrolls = slideCount > fit.slides;
  const shown: Status = failure
    ? { kind: "error", text: `No se pudieron preparar las diapositivas: ${failure.replace(/\.$/, "")}.` }
    : slides
      ? status
      : { kind: "work", text: next === 2 ? "Preparando en alta resolución…" : single ? "Preparando la diapositiva…" : "Preparando las diapositivas…" };
  const vars = {
    "--count": slideCount,
    "--fit": scrolls ? fit.peek : slideCount,
    "--min-w": `${fit.minWidth}px`,
    "--ratio": size.width / size.height,
    "--warnings": warnings.length,
  } as CSSProperties;
  const waiting = busy || undefined;

  // Clic en el fondo: el diálogo no tiene relleno propio, así que solo el fondo apunta a él. Un
  // arrastre que empieza adentro y termina afuera no cierra.
  const onPointerDown = (e: PointerEvent) => {
    pressedOutside.current = e.target === e.currentTarget;
  };

  return (
    <dialog
      ref={dialogRef}
      className="dk-export"
      style={vars}
      data-single={single || undefined}
      tabIndex={-1}
      aria-labelledby="dk-export-title"
      aria-describedby="dk-export-sub"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        // Solo si lo cerró el navegador; el cierre de la limpieza (o de StrictMode) no cuenta.
        if (dialogRef.current && !dialogRef.current.open) onClose();
      }}
      onPointerDown={onPointerDown}
      onClick={(e) => {
        if (e.target === e.currentTarget && pressedOutside.current) onClose();
      }}
      // Los atajos del lienzo (borrar, mover) no deben actuar detrás del diálogo.
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="dk-export-box">
        <header className="dk-export-head">
          <h2 id="dk-export-title">Exportar carrusel</h2>
          <p id="dk-export-sub">
            {slideCount} {single ? "diapositiva" : "diapositivas"} · JPG {size.width}×{size.height}
            {!single && " · numeradas en orden"}
          </p>
          <button type="button" className="dk-icon-btn dk-export-close" aria-label="Cerrar" title="Cerrar" onClick={onClose}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M3 3 L15 15 M15 3 L3 15" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
        </header>

        <div
          ref={stripRef}
          className="dk-export-strip dk-scroll"
          role="group"
          aria-label="Vista previa del carrusel"
          aria-busy={!urls && !failure}
          tabIndex={scrolls ? 0 : undefined}
        >
          {Array.from({ length: slideCount }, (_, i) => (
            <figure key={i} className="dk-export-slide" data-state={urls ? "ready" : failure ? "failed" : "loading"}>
              <div className="dk-export-frame">
                {urls && <img src={urls[i]} alt={`Diapositiva ${i + 1} de ${slideCount}`} draggable={false} />}
              </div>
              <figcaption>{(slides ?? preview)?.[i]?.filename ?? "\u00a0"}</figcaption>
            </figure>
          ))}
        </div>

        <div className="dk-export-foot">
          {warnings.length > 0 && (
            <ul className="dk-export-warnings">
              {warnings.map((w) => (
                <li key={w.text} className="dk-note dk-warn">
                  {w.text}{" "}
                  {w.action && (
                    <button type="button" className="dk-link" onClick={w.action.onClick}>
                      {w.action.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="dk-export-size">
            <div className="dk-export-sizes" role="group" aria-label="Tamaño de las imágenes">
              {([1, 2] as const).map((f) => {
                const s = exportSize(preset, f);
                return (
                  <button key={f} type="button" aria-pressed={factor === f} aria-disabled={waiting} onClick={() => pickFactor(f)}>
                    {f === 1 ? "Instagram" : "Alta resolución"}
                    <span>
                      {s.width}×{s.height}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="dk-note">{factor === 2 ? HI_RES_NOTE : "El tamaño que usa Instagram."}</p>
          </div>
          <div className="dk-export-actions">
            <button ref={primaryRef} type="button" className="dk-btn dk-btn-primary" disabled={!slides} aria-disabled={waiting} onClick={download}>
              {single ? "Descargar JPG" : `Descargar ${slideCount} JPG`}
            </button>
            {!single && (
              <button type="button" className="dk-btn" disabled={!slides} aria-disabled={waiting} onClick={downloadZip}>
                Descargar en .zip
              </button>
            )}
            {shareable && (
              <button type="button" className="dk-btn" disabled={!slides} aria-disabled={waiting} onClick={share}>
                Compartir
              </button>
            )}
            <div className="dk-export-status" role="status" data-kind={shown?.kind}>
              {shown?.kind === "done" && (
                <svg className="dk-export-check" width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M4 10.5 L8.5 15 L16 6" fill="none" stroke="currentColor" strokeWidth="2.5" />
                </svg>
              )}
              <span>
                {shown?.text}
                {failure && (
                  <>
                    {" "}
                    <button type="button" className="dk-link" onClick={retry}>
                      Reintentar
                    </button>
                  </>
                )}
              </span>
            </div>
          </div>
          <p className="dk-note">Las fotos no salen de este computador: todo se procesa en tu navegador.</p>
        </div>
      </div>
    </dialog>
  );
}
