// El lienzo de escritorio: ocupa todo el espacio libre y se recorre y acerca como un plano. El
// `Stage` mide lo que la ventana, no lo que el carrusel: con 20 diapositivas grandes, un lienzo del
// ancho completo pasaría el máximo que admiten los navegadores.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent, type Ref, type TouchEvent, type TouchList } from "react";
import { Group, Layer as KLayer, Line, Rect as KRect, Shape, Stage, Text } from "react-konva";
import type Konva from "konva";
import { MAX_CELL_ZOOM, PRESETS, canvasSize, layerBounds, pointInPolygon, sliceWindows, tracePolygon, type Cell, type Layer, type Photo, type PresetId } from "../geometry.ts";
import { drawCredits, hasCredits, type Credits } from "../credits.ts";
import type { Slot } from "../arrange.ts";
import { BACKGROUND, CANVAS, CellNode, LayerFrame, LayerNode } from "../stageNodes.tsx";
import { SLOT_MIME, readSlot, type Selection } from "./types.ts";
import { PAD, clampPan, clampScale, overflows, panForZoom, resolveView, visibleSlides, type Point, type Size, type View } from "./view.ts";

const AMBER = CANVAS.seam;
/** Lo que sobresale de las diapositivas no se exporta: se ve apagado. */
const OUTSIDE = "rgba(10, 10, 10, 0.78)";

export interface CanvasHandle {
  /** Acerca o aleja desde el centro. */
  zoomBy: (factor: number) => void;
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = () => window.matchMedia("(pointer: coarse)").matches;
/** Elementos que usan la barra espaciadora por su cuenta. */
const usesSpace = (t: EventTarget | null) => t instanceof HTMLElement && t.closest("button, [role=button], a, input, select, textarea") !== null;

export function Canvas(props: {
  ref: Ref<CanvasHandle>;
  preset: PresetId;
  slideCount: number;
  templateId: string;
  cells: Cell[];
  radius: number;
  photos: Record<number, Photo>;
  layers: Layer[];
  credits: Credits;
  colorKey: string | null;
  selection: Selection;
  onSelection: (s: Selection) => void;
  /** Hay una foto elegida que espera destino: el próximo clic en un espacio la ubica. */
  placing: boolean;
  onPlace: (cell: number) => void;
  onPatchPhoto: (index: number, patch: Partial<Photo>) => void;
  onPatchLayer: (id: string, patch: Partial<Layer>) => void;
  /** Una foto de la bandeja soltada sobre un espacio, o fuera de ellos (`null`). */
  onDropSlot: (from: Slot, cell: number | null) => void;
  onFiles: (files: FileList, cell?: number) => void;
  onOpenCell: (cell: number) => void;
  view: View;
  onView: (v: View) => void;
  /** Escala y modo que resultan de la vista elegida, para los controles. */
  onResolved: (r: { scale: number; mode: "all" | "height" | "custom" }) => void;
}) {
  const { preset, slideCount, cells, photos, layers, selection, placing, view } = props;
  const boxRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  /** Espacio bajo el puntero mientras se suelta algo o se elige destino. */
  const [target, setTarget] = useState<number | null>(null);
  const [fileOver, setFileOver] = useState(false);
  const [space, setSpace] = useState(false);
  const [visible, setVisible] = useState<number[]>([]);

  useLayoutEffect(() => {
    const el = boxRef.current!;
    const measure = () => setBox((b) => (b.width === el.clientWidth && b.height === el.clientHeight ? b : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const p = PRESETS[preset];
  const canvas = canvasSize(preset, slideCount);
  const windows = sliceWindows(preset, slideCount);
  const { scale, mode } = resolveView(view, box, canvas, coarse());
  const over = overflows(scale, box, canvas);
  const ready = box.width > 0 && box.height > 0;

  const { onResolved } = props;
  useEffect(() => {
    if (ready) onResolved({ scale, mode });
  }, [scale, mode, ready]);

  // ---- Posición. Vive fuera del estado: moverse no vuelve a dibujar React, solo Konva.
  const pan = useRef<Point>({ x: PAD.x, y: PAD.top });
  /** Medidas con que se calculó `pan`, para conservar el centro cuando cambian. */
  const last = useRef<{ scale: number; box: Size; slideCount: number } | null>(null);
  const anim = useRef(0);

  const applyPan = (next: Point) => {
    const at = clampPan(next, scale, box, canvas);
    pan.current = at;
    stageRef.current?.position(at);
    const seen = visibleSlides(at, scale, box, p.width, slideCount);
    setVisible((v) => (v.join() === seen.join() ? v : seen));
  };
  const moveTo = (next: Point) => {
    cancelAnimationFrame(anim.current);
    const from = pan.current;
    const to = clampPan(next, scale, box, canvas);
    if (reducedMotion() || Math.hypot(to.x - from.x, to.y - from.y) < 2) return applyPan(to);
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 260);
      const e = 1 - (1 - t) ** 3;
      applyPan({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
      if (t < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  /** Punto de la pantalla que debe quedarse quieto en el próximo cambio de escala. */
  const anchor = useRef<Point | null>(null);
  useLayoutEffect(() => {
    if (!ready) return;
    cancelAnimationFrame(anim.current);
    const was = last.current;
    last.current = { scale, box, slideCount };
    let next = pan.current;
    if (was && (was.scale !== scale || was.box !== box)) {
      const at = anchor.current ?? { x: was.box.width / 2, y: was.box.height / 2 };
      const zoomed = panForZoom(next, was.scale, scale, at);
      next = anchor.current ? zoomed : { x: zoomed.x + (box.width - was.box.width) / 2, y: zoomed.y + (box.height - was.box.height) / 2 };
      // Si estaba al comienzo, sigue al comienzo: no aparece cortada la primera diapositiva.
      if (!anchor.current && pan.current.x >= PAD.x - 1) next.x = Math.max(next.x, PAD.x);
    }
    anchor.current = null;
    applyPan(next);
    // Al sumar una diapositiva se va hasta ella.
    if (was && slideCount > was.slideCount) moveTo({ x: -Infinity, y: pan.current.y });
  }, [scale, box, ready, slideCount, preset]);

  const zoomTo = (to: number, at: Point) => {
    const next = clampScale(to, box, canvas);
    if (Math.abs(next - scale) < 1e-4) return;
    anchor.current = at;
    props.onView(next);
  };
  useImperativeHandle(props.ref, () => ({ zoomBy: (factor) => zoomTo(scale * factor, { x: box.width / 2, y: box.height / 2 }) }));

  const showSlide = (i: number) => moveTo({ x: box.width / 2 - (i + 0.5) * p.width * scale, y: pan.current.y });

  // Lo que se elige en la bandeja puede estar fuera de la vista: el lienzo va hasta allá.
  const selBounds = selection?.kind === "cell" ? cells[selection.index]?.bounds : undefined;
  const selLayer = selection?.kind === "layer" ? layers.find((l) => l.id === selection.id) : undefined;
  const selKey = selection ? (selection.kind === "cell" ? `c${selection.index}` : selection.id) : "";
  useEffect(() => {
    const b = selBounds ?? (selLayer && layerBounds(selLayer));
    if (!b || !ready || !over.x) return;
    const left = pan.current.x + b.x * scale;
    const right = left + b.width * scale;
    if (left >= 0 && right <= box.width) return;
    // Si se hizo clic en ella, ya se está viendo: solo se mueve cuando queda menos de la mitad a la vista.
    const shown = Math.min(right, box.width) - Math.max(left, 0);
    if (shown >= Math.min(b.width * scale, box.width) / 2) return;
    moveTo({ x: box.width / 2 - (b.x + b.width / 2) * scale, y: pan.current.y });
  }, [selKey]);

  // ---- Puntero
  const toCanvas = (clientX: number, clientY: number): Point => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: (clientX - r.left - pan.current.x) / scale, y: (clientY - r.top - pan.current.y) / scale };
  };
  const cellAt = (clientX: number, clientY: number): number | null => {
    const at = toCanvas(clientX, clientY);
    const i = cells.findIndex((c) => pointInPolygon(c.points, at.x, at.y));
    return i >= 0 ? i : null;
  };

  const endPan = useRef<(() => void) | null>(null);
  /** Dónde y cómo empezó el último toque o clic. */
  const press = useRef<{ x: number; y: number; button: number; single: boolean; selection: Selection }>({ x: 0, y: 0, button: 0, single: true, selection: null });
  // Dos dedos sobre el lienzo; el resto del gesto está más abajo.
  const pinch = useRef<{ dist: number; mid: Point; photo: { cell: number; zoom: number } | null } | null>(null);
  const startPan = ({ clientX: x, clientY: y, pointerId }: { clientX: number; clientY: number; pointerId: number }) => {
    if ((!over.x && !over.y) || pinch.current) return;
    endPan.current?.();
    cancelAnimationFrame(anim.current);
    const from = pan.current;
    const el = boxRef.current!;
    el.classList.add("is-panning");
    // Solo el puntero que empezó: un segundo dedo es un pellizco, no otro arrastre.
    const move = (e: PointerEvent) => {
      if (e.pointerId === pointerId) applyPanRef.current({ x: from.x + e.clientX - x, y: from.y + e.clientY - y });
    };
    const end = (e?: PointerEvent) => {
      if (e && e.pointerId !== pointerId) return;
      endPan.current = null;
      el.classList.remove("is-panning");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    endPan.current = () => end();
  };
  useEffect(() => () => endPan.current?.(), []);
  // Los oyentes de ventana y de rueda duran más que un dibujo: leen siempre la versión vigente.
  const applyPanRef = useRef(applyPan);
  applyPanRef.current = applyPan;

  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    cancelAnimationFrame(anim.current);
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? box.height : 1;
    if (e.ctrlKey || e.metaKey) {
      // Pellizcar en el trackpad llega como Ctrl + rueda. Sobre la foto elegida acerca la foto.
      const factor = Math.exp(-Math.max(-25, Math.min(25, e.deltaY * unit)) * 0.01);
      const cell = selection?.kind === "cell" && cellAt(e.clientX, e.clientY) === selection.index ? selection.index : null;
      const photo = cell === null ? undefined : photos[cell];
      if (photo) return props.onPatchPhoto(cell!, { zoom: Math.min(MAX_CELL_ZOOM, Math.max(1, photo.zoom * factor)) });
      const r = boxRef.current!.getBoundingClientRect();
      return zoomTo(scale * factor, { x: e.clientX - r.left, y: e.clientY - r.top });
    }
    let dx = e.deltaX * unit;
    let dy = e.deltaY * unit;
    // Con un mouse solo hay rueda vertical: si no queda nada arriba ni abajo, recorre el carrusel.
    if (!over.y && Math.abs(dy) > Math.abs(dx)) [dx, dy] = [dy, 0];
    applyPan({ x: pan.current.x - dx, y: pan.current.y - dy });
  };
  const wheelRef = useRef(wheel);
  wheelRef.current = wheel;
  useEffect(() => {
    // Nativo: React registra `wheel` como pasivo y no dejaría evitar el zoom de la página.
    const el = boxRef.current!;
    const on = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.defaultPrevented || usesSpace(e.target)) return;
      e.preventDefault();
      setSpace(true);
    };
    const up = (e: KeyboardEvent) => e.code === "Space" && setSpace(false);
    const blur = () => setSpace(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  // Dos dedos: mueven y acercan (la foto elegida si empiezan sobre ella; si no, el lienzo).
  /** Fotos que dejaron de poder arrastrarse mientras dura el gesto. */
  const frozen = useRef<Konva.Node[]>([]);
  const between = (t: TouchList) => ({
    dist: Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY),
    mid: { x: (t[0]!.clientX + t[1]!.clientX) / 2, y: (t[0]!.clientY + t[1]!.clientY) / 2 },
  });
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 2) return;
    endPan.current?.();
    press.current.single = false;
    // El primer dedo ya tocó una foto: Konva la arrastraría en cuanto se moviera. Sin `draggable`
    // suelta también la que está por empezar.
    frozen.current = stageRef.current?.find((n: Konva.Node) => n.draggable()) ?? [];
    frozen.current.forEach((n) => n.draggable(false));
    const g = between(e.touches);
    // El primer dedo ya eligió la foto que tocó: cuenta la que estaba elegida antes del gesto.
    const was = press.current.selection;
    const cell = was?.kind === "cell" && cellAt(g.mid.x, g.mid.y) === was.index ? was.index : null;
    pinch.current = { ...g, photo: cell !== null && photos[cell] ? { cell, zoom: photos[cell].zoom } : null };
  };
  const onTouchMove = (e: TouchEvent) => {
    const from = pinch.current;
    if (!from || e.touches.length !== 2) return;
    const g = between(e.touches);
    if (from.photo) {
      props.onPatchPhoto(from.photo.cell, { zoom: Math.min(MAX_CELL_ZOOM, Math.max(1, (from.photo.zoom * g.dist) / from.dist)) });
      return;
    }
    const r = boxRef.current!.getBoundingClientRect();
    applyPan({ x: pan.current.x + g.mid.x - from.mid.x, y: pan.current.y + g.mid.y - from.mid.y });
    if (Math.abs(g.dist / from.dist - 1) > 0.02) {
      zoomTo((scale * g.dist) / from.dist, { x: g.mid.x - r.left, y: g.mid.y - r.top });
      pinch.current = { ...from, ...g };
    } else pinch.current = { ...from, mid: g.mid };
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (e.touches.length >= 2) return;
    pinch.current = null;
    frozen.current.forEach((n) => n.draggable(true));
    frozen.current = [];
  };

  const onMouseMove = (e: MouseEvent) => {
    if (placing) setTarget(cellAt(e.clientX, e.clientY));
  };
  useEffect(() => {
    if (!placing) setTarget(null);
  }, [placing]);

  // ---- Soltar fotos de la bandeja o archivos del computador
  const onDragOver = (e: DragEvent) => {
    const files = e.dataTransfer.types.includes("Files");
    if (!files && !e.dataTransfer.types.includes(SLOT_MIME)) return;
    // Sin frenar la propagación: la ventana necesita verlo para quitar su propio aviso.
    e.preventDefault();
    e.dataTransfer.dropEffect = files ? "copy" : "move";
    setFileOver(files);
    setTarget(cellAt(e.clientX, e.clientY));
  };
  const endDrop = () => {
    setTarget(null);
    setFileOver(false);
  };
  const onDrop = (e: DragEvent) => {
    endDrop();
    const cell = cellAt(e.clientX, e.clientY);
    const from = readSlot(e.dataTransfer);
    if (!from && !e.dataTransfer.files.length) return;
    e.preventDefault();
    e.stopPropagation();
    if (from) props.onDropSlot(from, cell);
    else props.onFiles(e.dataTransfer.files, cell ?? undefined);
  };

  /** Clic en una celda o en una foto suelta: elige, o ubica la foto que espera destino. */
  const choose = (s: NonNullable<Selection>) => {
    if (!placing) return props.onSelection(s);
    if (s.kind === "cell") return props.onPlace(s.index);
    // Una foto suelta no debe impedir elegir el espacio que tapa.
    const at = stageRef.current?.getPointerPosition();
    const r = boxRef.current!.getBoundingClientRect();
    const i = at ? cellAt(at.x + r.left, at.y + r.top) : null;
    if (i !== null) props.onPlace(i);
  };

  /** Abre el selector solo con un clic de verdad: Konva avisa igual tras arrastrar, pellizcar o usar el botón derecho. */
  const openCell = (i: number) => {
    const from = press.current;
    const at = stageRef.current?.getPointerPosition();
    const r = boxRef.current!.getBoundingClientRect();
    if (!from.single || from.button !== 0 || (at && Math.hypot(at.x + r.left - from.x, at.y + r.top - from.y) > 5)) return;
    props.onOpenCell(i);
  };

  const px = 1 / scale;
  const far = 40000;
  const cursor = placing ? "is-placing" : space && (over.x || over.y) ? "is-space" : over.x || over.y ? "is-pannable" : "";

  return (
    <div
      ref={boxRef}
      className={`cv ${cursor}${fileOver && target === null ? " is-drop" : ""}`}
      role="group"
      aria-label={`Lienzo: ${slideCount} ${slideCount === 1 ? "diapositiva" : "diapositivas"}`}
      onPointerDownCapture={(e) => {
        if (e.isPrimary) press.current = { x: e.clientX, y: e.clientY, button: e.button, single: true, selection };
        if (!space && e.button !== 1) return;
        e.preventDefault();
        startPan(e);
      }}
      // El botón del medio desplaza: Konva no debe enterarse, o elegiría la foto de abajo.
      onMouseDownCapture={(e) => e.button === 1 && (e.preventDefault(), e.stopPropagation())}
      onMouseMove={onMouseMove}
      onMouseLeave={() => placing && setTarget(null)}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      onDragOver={onDragOver}
      onDragLeave={(e) => !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) && endDrop()}
      onDrop={onDrop}
    >
      {ready && (
        <Stage
          ref={stageRef}
          width={box.width}
          height={box.height}
          scaleX={scale}
          scaleY={scale}
          listening={!space}
          onPointerDown={(e) => {
            const t = e.target;
            if (t !== t.getStage() && t.name() !== "paper" && t.name() !== "empty") return;
            if (e.evt.button !== 0) return;
            if (!placing) props.onSelection(null);
            startPan(e.evt);
          }}
        >
          <KLayer>
            <KRect name="paper" width={canvas.width} height={canvas.height} fill={BACKGROUND} />
            {cells.map((cell, i) => (
              <CellNode
                key={`${props.templateId}-${i}`}
                cell={cell}
                radius={props.radius}
                photo={photos[i]}
                colorKey={props.colorKey}
                selected={selection?.kind === "cell" && selection.index === i}
                selectColor={AMBER}
                viewScale={scale}
                onSelect={() => (placing || photos[i]) && choose({ kind: "cell", index: i })}
                onOpenEmpty={placing ? undefined : () => openCell(i)}
                onPhotoChange={(patch) => props.onPatchPhoto(i, patch)}
              />
            ))}
            {layers.map((l) => (
              <LayerNode
                key={l.id}
                layer={l}
                colorKey={props.colorKey}
                selected={selection?.kind === "layer" && selection.id === l.id}
                framed={false}
                onSelect={() => choose({ kind: "layer", id: l.id })}
                onChange={(patch) => props.onPatchLayer(l.id, patch)}
              />
            ))}
          </KLayer>
          <KLayer listening={false}>
            {hasCredits(props.credits) && <Shape sceneFunc={(ctx) => drawCredits(ctx._context, props.credits, p.width, p.height, slideCount, 0)} />}
            {windows.slice(1).map((w) => (
              <Group key={w.x}>
                <Line points={[w.x, 0, w.x, canvas.height]} stroke={CANVAS.seamUnder} strokeWidth={4 * px} />
                <Line points={[w.x, 0, w.x, canvas.height]} stroke={CANVAS.seam} strokeWidth={2 * px} dash={[7 * px, 5 * px]} />
              </Group>
            ))}
            {layers.length > 0 && (
              <>
                <KRect x={-far} y={-far} width={far * 2 + canvas.width} height={far} fill={OUTSIDE} />
                <KRect x={-far} y={canvas.height} width={far * 2 + canvas.width} height={far} fill={OUTSIDE} />
                <KRect x={-far} y={0} width={far} height={canvas.height} fill={OUTSIDE} />
                <KRect x={canvas.width} y={0} width={far} height={canvas.height} fill={OUTSIDE} />
              </>
            )}
            {windows.map((w, i) => (
              <Text
                key={w.x}
                text={String(i + 1)}
                x={w.x}
                y={-21 * px}
                width={w.width}
                align="center"
                fontSize={12 * px}
                fontFamily='"IBM Plex Mono", monospace'
                fill={visible.includes(i) ? AMBER : "#8a8a8a"}
              />
            ))}
            {target !== null && cells[target] && (
              <Shape
                sceneFunc={(ctx, shape) => {
                  tracePolygon(ctx, cells[target]!.points, props.radius, 0, 0);
                  ctx.fillStrokeShape(shape);
                }}
                fill="rgba(247, 168, 16, 0.28)"
                stroke={AMBER}
                strokeWidth={3 * px}
              />
            )}
          </KLayer>
          <KLayer>{selLayer && <LayerFrame key={selLayer.id} layerId={selLayer.id} color={AMBER} />}</KLayer>
        </Stage>
      )}
      {over.x && slideCount > 1 && (
        <nav className="cv-index" aria-label="Ir a una diapositiva" style={{ width: slideCount * 32 }}>
          {windows.map((w, i) => (
            <button key={w.x} type="button" className="cv-jump" aria-current={visible.includes(i) || undefined} aria-label={`Ir a la diapositiva ${i + 1}`} onClick={() => showSlide(i)}>
              {i + 1}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
