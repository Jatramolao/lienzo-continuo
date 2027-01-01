// Exportar en el teléfono: las diapositivas terminadas ocupan lo que sobra de pantalla y los botones
// quedan siempre a la vista. Se preparan al abrir: así "Compartir" abre el menú en el mismo toque (el
// navegador lo rechaza si pasa demasiado tiempo entre el toque y la llamada).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { HI_RES_NOTE, downloadSlides, exportSize, savesViaShare, shareSlides, type ExportFactor, type ExportedSlide } from "../export.ts";
import type { PresetId } from "../geometry.ts";
import { IconCheckDraw, IconClose } from "./icons.tsx";

export type MakeSlides = (factor: ExportFactor, signal?: AbortSignal, onProgress?: (done: number) => void) => Promise<ExportedSlide[]>;

const isAbort = (err: unknown) => err instanceof DOMException && err.name === "AbortError";

export function ExportSheet({
  makeSlides,
  preset,
  slideCount,
  warning,
  onClose,
}: {
  makeSlides: MakeSlides;
  preset: PresetId;
  slideCount: number;
  warning: string;
  onClose: () => void;
}) {
  const [factor, setFactor] = useState<ExportFactor>(1);
  /** Lo ya preparado en cada tamaño: volver a uno no lo prepara de nuevo. */
  const [sets, setSets] = useState<Partial<Record<ExportFactor, ExportedSlide[]>>>({});
  /** La vista previa siempre muestra las de 1080: se ven iguales y ocupan cuatro veces menos memoria. */
  const [urls, setUrls] = useState<string[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"share" | "save" | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Diálogo nativo: encierra el foco, cierra con Escape y devuelve el foco al botón que lo abrió.
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  const doneTimer = useRef(0);
  const flash = (what: "share" | "save") => {
    setDone(what);
    clearTimeout(doneTimer.current);
    doneTimer.current = window.setTimeout(() => setDone(null), 2200);
  };
  useEffect(() => () => clearTimeout(doneTimer.current), []);

  // Primero las de 1080; las de alta resolución, solo si se eligen y después: nunca las dos a la vez.
  const next: ExportFactor | null = !sets[1] ? 1 : factor === 2 && !sets[2] ? 2 : null;
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!next) return;
    const abort = new AbortController();
    setProgress(0);
    // En fila: si se cancela a mitad de camino, la tanda nueva espera a que la anterior suelte su memoria.
    const job = queue.current.then(() => (abort.signal.aborted ? null : makeSlides(next, abort.signal, (v) => !abort.signal.aborted && setProgress(v))));
    queue.current = job.catch(() => null);
    job.then(
      (made) => !abort.signal.aborted && made && setSets((cur) => ({ ...cur, [next]: made })),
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

  const pickFactor = (f: ExportFactor) => {
    if (busy || f === factor) return;
    setFactor(f);
    setNote("");
    setDone(null);
    // Si había fallado, cambiar de tamaño también reintenta.
    if (failure) setAttempt((n) => n + 1);
    setFailure("");
  };
  const retry = () => {
    setFailure("");
    setAttempt((n) => n + 1);
  };

  const run = async (action: (s: ExportedSlide[]) => Promise<void>) => {
    if (!slides || busy) return;
    setBusy(true);
    setNote("");
    try {
      await action(slides);
    } catch (err) {
      if (!isAbort(err)) setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const share = () =>
    run(async (s) => {
      const shared = await shareSlides(s).catch((err: unknown) => {
        // `canShare` no avisa del tope de peso o de cantidad de algunos navegadores: se sabe recién al intentarlo.
        if (isAbort(err)) throw err;
        throw new Error(`El navegador no pudo compartir las imágenes. Usa Guardar en el teléfono${factor === 2 ? " o elige 1080 px" : ""}.`);
      });
      if (!shared) throw new Error("Este navegador no puede compartir archivos. Usa Guardar en el teléfono.");
      flash("share");
    });
  const save = () =>
    run(async (s) => {
      if (savesViaShare()) {
        // En iPhone la única vía a Fotos es la hoja de compartir: "Guardar imágenes".
        const shared = await shareSlides(s).catch((err: unknown) => {
          if (isAbort(err)) throw err;
          return false;
        });
        if (shared) return flash("save");
        await downloadSlides(s);
        setNote("Se guardaron en Archivos › Descargas.");
        return;
      }
      await downloadSlides(s);
      flash("save");
      setNote(`${s.length} ${s.length === 1 ? "imagen guardada" : "imágenes guardadas"} en Descargas.`);
    });

  const size = exportSize(preset, factor);
  const loading = !slides && !failure;
  const tip = [
    factor === 2 ? HI_RES_NOTE : slideCount > 1 ? "Si Instagram las desordena, guárdalas y elígelas desde ahí." : "",
    savesViaShare() ? "Para guardar en Fotos, elige «Guardar imágenes»." : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <dialog
      ref={dialogRef}
      className="ph-export"
      tabIndex={-1}
      aria-labelledby="ph-export-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        // Solo si lo cerró el navegador; el cierre de la limpieza no cuenta.
        if (dialogRef.current && !dialogRef.current.open) onClose();
      }}
      // Suprimir no debe quitar fotos detrás de la ventana.
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="ph-export-head">
        <div>
          <h2 id="ph-export-title" className="ph-export-title">
            Listo para publicar
          </h2>
          <p className="ph-note">
            {slideCount} {slideCount === 1 ? "diapositiva" : "diapositivas"} · JPG {size.width}×{size.height}
          </p>
        </div>
        <button type="button" className="ph-sq" aria-label="Cerrar" onClick={onClose}>
          <IconClose />
        </button>
      </header>

      <div className="ph-export-strip" role="group" aria-label="Vista previa" aria-busy={!urls && !failure} tabIndex={slideCount > 1 ? 0 : undefined}>
        {Array.from({ length: slideCount }, (_, i) => (
          <figure key={i} className="ph-export-item" data-loading={!urls && !failure ? "" : undefined} style={{ aspectRatio: `${size.width} / ${size.height}`, "--ratio": size.width / size.height } as CSSProperties}>
            {urls && <img src={urls[i]} alt={`Diapositiva ${i + 1} de ${slideCount}`} />}
            <figcaption>{i + 1}</figcaption>
          </figure>
        ))}
      </div>

      <div className="ph-export-foot">
        {warning && <p className="ph-note ph-note-warn">{warning}</p>}
        <div className="ph-seg" role="group" aria-label="Tamaño de las imágenes">
          {([1, 2] as const).map((f) => (
            <button key={f} type="button" aria-pressed={factor === f} disabled={busy} onClick={() => pickFactor(f)}>
              {f === 1 ? "Instagram" : "Alta resolución"}
              <span>{exportSize(preset, f).width} px</span>
            </button>
          ))}
        </div>
        {failure ? (
          <button type="button" className="ph-cta ph-wide" onClick={retry}>
            Reintentar
          </button>
        ) : (
          <button type="button" className="ph-cta ph-wide ph-progress" data-state={loading ? "loading" : undefined} disabled={loading || busy} onClick={share}>
            {loading && <span className="ph-progress-bar" aria-hidden="true" style={{ transform: `scaleX(${Math.max(0.02, progress)})` }} />}
            <span className="ph-progress-label" key={loading ? "loading" : done === "share" ? "done" : "ready"}>
              {loading ? (
                next === 2 ? "Preparando alta resolución…" : "Preparando diapositivas…"
              ) : done === "share" ? (
                <>
                  <IconCheckDraw /> Compartido
                </>
              ) : factor === 1 ? (
                "Compartir en Instagram"
              ) : (
                "Compartir"
              )}
            </span>
          </button>
        )}
        <button type="button" className="ph-outline ph-wide ph-progress" data-state={done === "save" ? "done" : undefined} disabled={!slides || busy} onClick={save}>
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
        {failure || note ? (
          <p className="ph-note ph-note-warn" role="status">
            {failure ? `No se pudieron preparar las diapositivas: ${failure.replace(/\.$/, "")}.` : note}
          </p>
        ) : (
          tip && <p className="ph-note">{tip}</p>
        )}
        <p className="ph-note">Las fotos no salen de este teléfono.</p>
      </div>
    </dialog>
  );
}
