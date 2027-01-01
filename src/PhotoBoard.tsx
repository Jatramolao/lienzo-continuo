// Fotos del carrusel en orden: las celdas de la plantilla, las que están sin ubicar y las sueltas.
// Se toca una foto y luego el lugar donde va. Es el panel del teléfono; el escritorio usa desktop/Tray.
import type { ReactNode } from "react";
import { canDistribute, spareIndexes, type Arrangement, type Slot } from "./arrange.ts";
import { PhotoThumb } from "./PhotoThumb.tsx";

const same = (a: Slot | null, b: Slot) =>
  a?.kind === "cell" ? b.kind === "cell" && a.index === b.index : a?.kind === "layer" && b.kind === "layer" && a.id === b.id;

export interface PhotoBoardProps extends Arrangement {
  cellCount: number;
  /** Hay un Look elegido: las miniaturas usan la copia con color. */
  colored: boolean;
  picked: Slot | null;
  onPicked: (s: Slot | null) => void;
  onMove: (from: Slot, to: number) => void;
  onLoosen: (index: number) => void;
  onRemove: (s: Slot) => void;
  onDistribute: () => void;
  /** Abre el selector de archivos; con `cell`, la primera foto va ahí. */
  onAdd: (cell?: number) => void;
}

export function PhotoBoard(p: PhotoBoardProps) {
  const { photos, layers, cellCount } = p;
  const spare = spareIndexes(photos, cellCount);
  // Lo elegido puede haber dejado de existir (se quitó la foto o cambió la plantilla).
  const picked = p.picked && (p.picked.kind === "cell" ? photos[p.picked.index] : layers.some((l) => l.id === (p.picked as { id: string }).id)) ? p.picked : null;

  const tap = (slot: Slot) => {
    if (same(picked, slot)) return p.onPicked(null);
    // Destino: una celda de la plantilla, o una sin ubicar si la elegida está en una celda (se
    // intercambian). En cualquier otro caso el toque solo cambia cuál está elegida.
    const fromCell = picked?.kind === "cell" && picked.index < cellCount;
    if (picked && slot.kind === "cell" && (slot.index < cellCount || fromCell)) {
      p.onMove(picked, slot.index);
      return p.onPicked(null);
    }
    if (slot.kind === "cell" && !photos[slot.index]) return p.onAdd(slot.index);
    p.onPicked(slot);
  };

  const chip = (slot: Slot, imageId: string | undefined, label: string, tag?: ReactNode) => (
    <button
      key={slot.kind === "cell" ? `c${slot.index}` : slot.id}
      type="button"
      className={`ph-thumb board-chip${imageId ? "" : ` ph-thumb-add`}`}
      aria-pressed={same(picked, slot)}
      aria-label={label}
      onClick={() => tap(slot)}
    >
      {imageId ? <PhotoThumb imageId={imageId} colored={p.colored} className="ph-thumb-img" /> : <span aria-hidden="true">+</span>}
      {tag && <span className="board-num">{tag}</span>}
    </button>
  );

  return (
    <>
      <div className="ph-strip board" role="group" aria-label="Orden de las fotos">
        {Array.from({ length: cellCount }, (_, i) =>
          chip({ kind: "cell", index: i }, photos[i]?.imageId, photos[i] ? `Foto del espacio ${i + 1}` : `Espacio ${i + 1}, vacío`, i + 1),
        )}
        {spare.length > 0 && <span className="board-label">Sin ubicar</span>}
        {spare.map((i, n) => chip({ kind: "cell", index: i }, photos[i]!.imageId, `Foto sin ubicar ${n + 1}`))}
        {layers.length > 0 && <span className="board-label">Sueltas</span>}
        {layers.map((l, n) => chip({ kind: "layer", id: l.id }, l.imageId, `Foto suelta ${n + 1}`))}
        {!cellCount && (
          <button type="button" className={`ph-thumb board-chip ph-thumb-add`} aria-label="Añadir fotos" onClick={() => p.onAdd()}>
            <span aria-hidden="true">+</span>
          </button>
        )}
      </div>
      <p className="ph-note" aria-live="polite">
        {picked
          ? cellCount
            ? "Toca dónde va, aquí o en el lienzo · si hay otra foto, se intercambian"
            : "En la plantilla Libre, las fotos van sueltas"
          : spare.length
            ? `${spare.length} sin ubicar: no ${spare.length === 1 ? "sale" : "salen"} en el carrusel`
            : cellCount
              ? "Toca una foto para cambiarla de lugar"
              : "Las fotos sueltas se mueven sobre el lienzo"}
      </p>
      {(picked || canDistribute(p, cellCount)) && (
        <div className="board-actions">
          {picked ? (
            <>
              {picked.kind === "cell" && (
                <button type="button" className="ph-chip" onClick={() => (p.onLoosen(picked.index), p.onPicked(null))}>
                  Dejar suelta
                </button>
              )}
              <button type="button" className="ph-chip" onClick={() => (p.onRemove(picked), p.onPicked(null))}>
                Quitar
              </button>
            </>
          ) : (
            <button type="button" className="ph-chip" onClick={p.onDistribute}>
              {cellCount ? "Llenar los espacios vacíos" : "Repartir en las diapositivas"}
            </button>
          )}
        </div>
      )}
    </>
  );
}
