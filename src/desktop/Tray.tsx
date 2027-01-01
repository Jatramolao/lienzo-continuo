// Bandeja de fotos del escritorio: los espacios de la plantilla en orden, las fotos sin ubicar y las
// sueltas. Mismo modelo que PhotoBoard (la versión del teléfono), con arrastre y archivos del computador.
import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { canDistribute, spareIndexes, type Slot } from "../arrange.ts";
import type { PhotoBoardProps } from "../PhotoBoard.tsx";
import { PhotoThumb } from "../PhotoThumb.tsx";
import { readSlot, sameSlot, SLOT_MIME, type Selection } from "./types.ts";
import "./tray.css";

export interface TrayProps {
  board: PhotoBoardProps;
  /** Por espacio, índices (base 0) de las diapositivas que toca. */
  cellSlides: number[][];
  selection: Selection;
  onSelect: (s: Selection) => void;
  /** Archivos del computador soltados en la bandeja; con `cell`, la primera foto va ahí. */
  onFiles: (files: FileList, cell?: number) => void;
  open: boolean;
  onToggle: () => void;
}

const slotKey = (s: Slot) => (s.kind === "cell" ? `c${s.index}` : `l${s.id}`);

/** " · diapositiva 1", " · diapositivas 1 y 2", " · diapositivas 1, 2 y 3" */
function slidesText(slides: number[] | undefined): string {
  if (!slides?.length) return "";
  const n = slides.map((s) => s + 1);
  if (n.length === 1) return ` · diapositiva ${n[0]}`;
  return ` · diapositivas ${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`;
}

export function Tray({ board, cellSlides, selection, onSelect, onFiles, open, onToggle }: TrayProps) {
  const { photos, layers, cellCount, colored } = board;
  const spare = spareIndexes(photos, cellCount);
  const total = Object.keys(photos).length + layers.length;

  const rowRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const uid = useId();
  const [dragged, setDragged] = useState<Slot | null>(null);
  /** Dónde caería lo que se arrastra: la clave de una ficha, "tray" (toda la bandeja) o nada. */
  const [over, setOver] = useState<string | null>(null);

  const exists = (s: Slot) => (s.kind === "cell" ? !!photos[s.index] : layers.some((l) => l.id === s.id));
  // Lo elegido puede haber dejado de existir (se quitó la foto o cambió la plantilla).
  const picked = board.picked && exists(board.picked) ? board.picked : null;
  const moving = dragged && exists(dragged) ? dragged : picked;
  const active = picked ?? selection;

  /** ¿La foto `from` puede ir a `to`? A un espacio, siempre; a sin ubicar, solo si sale de un espacio. */
  const canGo = (from: Slot, to: Slot) =>
    to.kind === "cell" &&
    !sameSlot(from, to) &&
    (to.index < cellCount || (!!photos[to.index] && from.kind === "cell" && from.index < cellCount));

  const move = (from: Slot, to: number) => {
    board.onMove(from, to);
    if (board.picked) board.onPicked(null);
  };

  const click = (slot: Slot) => {
    if (picked) {
      if (sameSlot(picked, slot)) return board.onPicked(null);
      if (slot.kind === "cell" && canGo(picked, slot)) return move(picked, slot.index);
    }
    if (slot.kind === "cell" && slot.index >= cellCount) return board.onPicked(slot);
    if (slot.kind === "cell" && !photos[slot.index]) return board.onAdd(slot.index);
    if (picked) board.onPicked(null);
    onSelect(slot);
  };

  // ---- Arrastre. Mientras dura, el navegador no deja leer qué foto viaja: se recuerda en `dragged`.

  /** La ficha bajo el puntero. */
  const slotAt = (e: DragEvent): Slot | null => {
    const key = (e.target as Element).closest?.<HTMLElement>("[data-slot]")?.dataset.slot;
    if (!key) return null;
    return key[0] === "c" ? { kind: "cell", index: Number(key.slice(1)) } : { kind: "layer", id: key.slice(1) };
  };

  const dragOver = (e: DragEvent) => {
    const slot = slotAt(e);
    const types = e.dataTransfer.types;
    let target: string | null = null;
    if (types.includes(SLOT_MIME)) {
      if (slot && (dragged ? canGo(dragged, slot) : slot.kind === "cell")) target = slotKey(slot);
      if (target) e.dataTransfer.dropEffect = "move";
    } else if (types.includes("Files")) {
      target = slot?.kind === "cell" && slot.index < cellCount ? slotKey(slot) : "tray";
      e.dataTransfer.dropEffect = "copy";
    }
    if (target) e.preventDefault();
    if (target !== over) setOver(target);
  };

  const dragLeave = (e: DragEvent<HTMLElement>) => {
    // También se dispara al pasar de una ficha a otra: solo cuenta salir de la bandeja.
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    setOver(null);
  };

  const drop = (e: DragEvent) => {
    setOver(null);
    setDragged(null);
    const slot = slotAt(e);
    const from = readSlot(e.dataTransfer);
    if (from) {
      // Se detiene aunque no haya destino: una foto de la app soltada aquí no es asunto de nadie más.
      e.preventDefault();
      e.stopPropagation();
      if (slot?.kind === "cell" && exists(from) && canGo(from, slot)) move(from, slot.index);
      return;
    }
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.dataTransfer.files.length) return;
    onFiles(e.dataTransfer.files, slot?.kind === "cell" && slot.index < cellCount ? slot.index : undefined);
  };

  // Si la ficha de origen desaparece al soltar (una suelta que pasó a un espacio), no recibe `dragend`.
  useEffect(() => {
    if (!dragged) return;
    const end = () => (setDragged(null), setOver(null));
    window.addEventListener("drop", end, true);
    window.addEventListener("dragend", end, true);
    return () => {
      window.removeEventListener("drop", end, true);
      window.removeEventListener("dragend", end, true);
    };
  }, [dragged]);

  // La rueda vertical recorre la fila. React registra `wheel` como pasivo y no dejaría detener la página.
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || row.scrollWidth <= row.clientWidth) return;
      e.preventDefault();
      row.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? row.clientWidth : 1);
    };
    row.addEventListener("wheel", wheel, { passive: false });
    return () => row.removeEventListener("wheel", wheel);
  }, [open]);

  // Lo activo queda a la vista. Se mueve solo la fila: `scrollIntoView` podría mover también la página.
  const activeKey = active ? slotKey(active) : null;
  useEffect(() => {
    const row = rowRef.current;
    const tile = activeKey && row?.querySelector(`[data-slot="${CSS.escape(activeKey)}"]`);
    if (!row || !tile) return;
    const r = row.getBoundingClientRect();
    const t = tile.getBoundingClientRect();
    const margin = 24;
    const by = t.left < r.left + margin ? t.left - r.left - margin : t.right > r.right - margin ? t.right - r.right + margin : 0;
    if (!by) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollBy({ left: by, behavior: still ? "auto" : "smooth" });
  }, [activeKey, open]);

  const tile = (slot: Slot, imageId: string | undefined, label: string, num?: number) => {
    const key = slotKey(slot);
    const cls = ["dk-tile"];
    if (!imageId) cls.push("dk-tile-empty");
    if (moving && cellCount && !sameSlot(moving, slot)) cls.push(canGo(moving, slot) ? "is-target" : "is-off");
    if (sameSlot(dragged, slot)) cls.push("is-dragged");
    if (over === key) cls.push("is-over");
    const common = {
      className: cls.join(" "),
      "data-slot": key,
      "aria-pressed": sameSlot(active, slot),
      "aria-label": label,
      title: label,
      onClick: () => click(slot),
    };
    const number = num !== undefined && <span className="dk-tile-num">{num}</span>;
    if (!imageId) {
      return (
        <button key={key} type="button" {...common}>
          <span aria-hidden="true">+</span>
          {number}
        </button>
      );
    }
    // No es un <button>: Firefox no deja arrastrarlos.
    return (
      <div
        key={key}
        role="button"
        tabIndex={0}
        {...common}
        draggable
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          if (!e.repeat) click(slot);
        }}
        onDragStart={(e) => {
          e.dataTransfer.setData(SLOT_MIME, JSON.stringify(slot));
          e.dataTransfer.effectAllowed = "move";
          setDragged(slot);
        }}
      >
        <PhotoThumb imageId={imageId} colored={colored} className="dk-tile-img" />
        {number}
      </div>
    );
  };

  const fits = canDistribute(board, cellCount);
  const warn = `${spare.length} sin ubicar`;
  const warnRest = `: no ${spare.length === 1 ? "sale" : "salen"} en el carrusel`;

  return (
    <section
      className={`tray${over === "tray" ? " is-over" : ""}`}
      aria-label="Fotos del carrusel"
      onDragOver={dragOver}
      onDragLeave={dragLeave}
      onDrop={drop}
    >
      <header className="tray-head">
        <h2 className="dk-eyebrow tray-title">
          Fotos <span className="tray-count">{total}</span>
        </h2>
        <p className="dk-note tray-status" aria-live="polite">
          {picked ? (
            cellCount ? "Elige dónde va, aquí o en el lienzo" : "En la plantilla Libre, las fotos van sueltas"
          ) : spare.length > 0 ? (
            <span className="dk-warn" title={warn + warnRest}>
              {warn}
              <span className="tray-rest">{warnRest}</span>
            </span>
          ) : null}
        </p>
        {/* Con una foto en espera, la nota manda; en la plantilla Libre repartir es la única salida. */}
        {fits && (!picked || !cellCount) && (
          <button
            type="button"
            className="dk-btn tray-fill"
            onClick={(e) => {
              board.onDistribute();
              if (board.picked) board.onPicked(null);
              // Este botón desaparece al terminar: con teclado, el foco no debe perderse con él.
              if (e.detail === 0) toggleRef.current?.focus();
            }}
          >
            {cellCount ? "Llenar los espacios vacíos" : "Repartir en las diapositivas"}
          </button>
        )}
        <button
          ref={toggleRef}
          type="button"
          className="dk-icon-btn tray-toggle"
          aria-expanded={open}
          aria-controls={open ? `${uid}row` : undefined}
          aria-label="Bandeja de fotos"
          title={open ? "Ocultar las fotos" : "Mostrar las fotos"}
          onClick={onToggle}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d={open ? "M3 6l5 5 5-5" : "M3 10l5-5 5 5"} />
          </svg>
        </button>
      </header>
      {open && (
        <div ref={rowRef} id={`${uid}row`} className="tray-row dk-scroll" role="group" aria-label="Orden de las fotos">
          {Array.from({ length: cellCount }, (_, i) =>
            tile(
              { kind: "cell", index: i },
              photos[i]?.imageId,
              (photos[i] ? `Foto del espacio ${i + 1}` : `Espacio ${i + 1}, vacío`) + slidesText(cellSlides[i]),
              i + 1,
            ),
          )}
          {spare.length > 0 && (
            <div className="tray-group" role="group" aria-labelledby={`${uid}spare`}>
              <span id={`${uid}spare`} className="dk-eyebrow tray-label">
                Sin ubicar
              </span>
              {spare.map((i, n) => tile({ kind: "cell", index: i }, photos[i]!.imageId, `Foto sin ubicar ${n + 1}`))}
            </div>
          )}
          {layers.length > 0 && (
            <div className="tray-group" role="group" aria-labelledby={`${uid}loose`}>
              <span id={`${uid}loose`} className="dk-eyebrow tray-label">
                Sueltas
              </span>
              {layers.map((l, n) => tile({ kind: "layer", id: l.id }, l.imageId, `Foto suelta ${n + 1}`))}
            </div>
          )}
          <button type="button" className="dk-tile dk-tile-empty tray-add" aria-label="Añadir fotos" title="Añadir fotos" onClick={() => board.onAdd()}>
            <span aria-hidden="true">+</span>
          </button>
        </div>
      )}
    </section>
  );
}
