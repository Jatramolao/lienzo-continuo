// Marco del escritorio: barra de arriba con los dos pasos y las acciones, avisos, y fotos que se
// sueltan en cualquier parte de la ventana (si no, el navegador abriría el archivo y se perdería todo).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Wordmark } from "../ui.tsx";
import "./desktop.css";
import "./shell.css";

export type Step = "color" | "carousel";

export function Shell(props: {
  step: Step;
  onStep: (s: Step) => void;
  onAddPhotos: () => void;
  /** Acción principal del paso. */
  action: ReactNode;
  message: string;
  /** Sin él, el aviso es de algo en curso y se va solo. */
  onDismiss?: () => void;
  onFiles: (files: FileList) => void;
  children: ReactNode;
}) {
  const { step, onStep } = props;
  const [over, setOver] = useState(false);
  const onFiles = useRef(props.onFiles);
  onFiles.current = props.onFiles;

  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      // Las zonas con destino propio (lienzo, bandeja) ya lo marcaron.
      if (!e.defaultPrevented) setOver(true);
      else setOver(false);
      e.preventDefault();
    };
    const onLeave = (e: DragEvent) => !e.relatedTarget && setOver(false);
    const clear = () => setOver(false);
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      if (!e.defaultPrevented && e.dataTransfer!.files.length) onFiles.current(e.dataTransfer!.files);
      e.preventDefault();
    };
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", clear, true);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", clear, true);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return (
    <div className="dk">
      <header className="sh-top">
        <Wordmark />
        <nav className="sh-steps" aria-label="Pasos">
          {(["color", "carousel"] as const).map((s, i) => (
            <button key={s} type="button" className="sh-step" aria-current={step === s ? "step" : undefined} onClick={() => onStep(s)}>
              <span className="sh-num">{i + 1}</span> {s === "color" ? "Color" : "Carrusel"}
            </button>
          ))}
        </nav>
        <div className="sh-actions">
          <button type="button" className="dk-btn" onClick={props.onAddPhotos}>
            Añadir fotos
          </button>
          {props.action}
        </div>
      </header>
      <div className="sh-body">{props.children}</div>
      <div className="sh-toast" role="status" aria-live="polite">
        {props.message && (
          <p>
            {props.message}
            {props.onDismiss && (
              <button type="button" className="dk-link" onClick={props.onDismiss}>
                Cerrar
              </button>
            )}
          </p>
        )}
      </div>
      {over && (
        <div className="sh-drop" aria-hidden="true">
          <p>Suelta las fotos</p>
        </div>
      )}
    </div>
  );
}
