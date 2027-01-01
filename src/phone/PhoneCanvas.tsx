// El lienzo del teléfono: se recorre deslizando, una diapositiva a la vez. Tocar una foto la elige;
// con la foto elegida, un dedo la encuadra y dos la acercan (las sueltas, además, giran).
//
// El desplazamiento es el nativo, que es lo más fluido, y el `Stage` de Konva cubre solo las
// diapositivas cercanas: avanza con ellas dentro de la pista (ver `drawnSlides`).
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { Group, Layer as KLayer, Line, Rect as KRect, Shape, Stage } from "react-konva";
import type Konva from "konva";
import {
  PRESETS,
  canvasSize,
  layerBounds,
  pointInPolygon,
  reshapeLayer,
  snapTurn,
  tracePolygon,
  zoomPhoto,
  type Cell,
  type Layer,
  type Photo,
  type Point,
  type PresetId,
  type Rect,
} from "../geometry.ts";
import { drawCredits, hasCredits, type Credits } from "../credits.ts";
import type { Slot } from "../arrange.ts";
import { BACKGROUND, CANVAS, CellNode, LayerFrame, LayerNode } from "../stageNodes.tsx";
import { currentSlide, drawnSlides, scrollToShow, slideScroll, slideWidth, trackOf, type Box } from "./layout.ts";

/** Más que esto entre apretar y soltar el mouse es un arrastre, no un clic. */
const CLICK_SLOP = 8;
/** Desde aquí Konva arrastra la foto elegida: ya no es un toque. */
const DRAG_START = 3;
/** Lo que tarda el desplazamiento suave antes de volver a calzar en una diapositiva. */
const SETTLE_MS = 450;

const smooth = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** Escala con la que una foto suelta cabe justo en una diapositiva. */
export const layerFit = (l: Layer, slide: { width: number; height: number }) => Math.min(slide.width / l.naturalWidth, slide.height / l.naturalHeight);
/** Cuánto se puede achicar o agrandar una foto suelta respecto de eso. */
export const LAYER_RANGE = { min: 0.1, max: 4 };

/** Foto suelta bajo el punto (de arriba hacia abajo), en coordenadas del lienzo. */
function layerAt(layers: Layer[], x: number, y: number): Layer | undefined {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i]!;
    const a = (-l.rotation * Math.PI) / 180;
    const dx = x - l.x;
    const dy = y - l.y;
    const lx = (dx * Math.cos(a) - dy * Math.sin(a)) / l.scale;
    const ly = (dx * Math.sin(a) + dy * Math.cos(a)) / l.scale;
    if (lx >= 0 && ly >= 0 && lx <= l.naturalWidth && ly <= l.naturalHeight) return l;
  }
  return undefined;
}

export interface CanvasHandle {
  showSlide: (i: number) => void;
}

interface Pinch {
  slot: Slot;
  photo?: Photo;
  layer?: Layer;
  dist: number;
  angle: number;
  mid: Point;
}

const spread = (t: TouchList) => {
  const [a, b] = [t[0]!, t[1]!];
  return {
    dist: Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)),
    angle: (Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) * 180) / Math.PI,
    mid: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 },
  };
};

export function PhoneCanvas(props: {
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
  selection: Slot | null;
  onSelection: (s: Slot | null) => void;
  /** Hay una foto elegida que espera su nuevo lugar: los espacios se marcan y el toque la ubica. */
  placing: boolean;
  onPlace: (cell: number | null) => void;
  onOpenEmpty: (cell: number) => void;
  onPatchPhoto: (index: number, patch: Partial<Photo>) => void;
  onPatchLayer: (id: string, patch: Partial<Layer>) => void;
  onCurrent: (slide: number) => void;
  /** Qué parte del carrusel se ve, en diapositivas: se avisa en cada cuadro del desplazamiento. */
  onView: (start: number, span: number) => void;
}) {
  const { preset, slideCount, cells, photos, layers, selection, credits, colorKey } = props;
  const areaRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const [box, setBox] = useState<Box>({ width: 0, height: 0 });
  const [scroll, setScroll] = useState(0);
  /** Calza en una diapositiva al soltar. Al editar no: una foto que cruza un corte quedaría a medias. */
  const [snapping, setSnapping] = useState(true);

  useLayoutEffect(() => {
    const el = areaRef.current!;
    const measure = () => setBox((b) => (b.width === el.clientWidth && b.height === el.clientHeight ? b : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const p = PRESETS[preset];
  const canvas = canvasSize(preset, slideCount);
  const slideW = slideWidth(box, p.width / p.height, slideCount);
  const viewScale = slideW / p.width;
  const stageH = Math.round(p.height * viewScale);
  const track = trackOf(box.width, slideW, slideCount);
  const ready = box.width > 0 && box.height > 0;
  const { from, count } = drawnSlides(scroll, box.width, slideW, slideCount, track);
  const drawn: Rect = { x: from * p.width, y: 0, width: count * p.width, height: p.height };
  const near = (b: Rect) => b.x < drawn.x + drawn.width && b.x + b.width > drawn.x;
  const same = (s: Slot | null, t: Slot) => (s?.kind === "cell" ? t.kind === "cell" && s.index === t.index : s?.kind === "layer" && t.kind === "layer" && s.id === t.id);

  // ---- Desplazamiento
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el || !ready) return;
    const at = el.scrollLeft;
    props.onView((at - track.pad) / slideW, box.width / slideW);
    props.onCurrent(currentSlide(at, box.width, slideW, slideCount, track));
    // Solo se vuelve a dibujar cuando cambian las diapositivas que hay que tener listas.
    if (drawnSlides(at, box.width, slideW, slideCount, track).from !== from) setScroll(at);
  };
  /** Adónde va el lienzo. Si cambia de tamaño en camino (se abre el panel), va igual, con las medidas nuevas. */
  const goal = useRef<{ slide: number } | { area: Rect } | null>(null);
  const goalTimer = useRef(0);
  const go = (to: { slide: number } | { area: Rect }) => {
    const el = scrollRef.current;
    if (!el) return;
    goal.current = to;
    clearTimeout(goalTimer.current);
    goalTimer.current = window.setTimeout(() => (goal.current = null), SETTLE_MS);
    const left =
      "slide" in to ? slideScroll(to.slide, box.width, slideW, track) : scrollToShow({ x: to.area.x * viewScale, width: to.area.width * viewScale }, el.scrollLeft, box.width, track);
    el.scrollTo({ left, behavior: smooth() });
  };
  useEffect(() => () => clearTimeout(goalTimer.current), []);
  const last = useRef<{ slideW: number; width: number; pad: number; slideCount: number } | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !ready) return;
    const was = last.current;
    last.current = { slideW, width: box.width, pad: track.pad, slideCount };
    // Al cambiar de tamaño (plegar el panel, girar el teléfono) se sigue viendo lo mismo.
    const resized = was && (was.slideW !== slideW || was.width !== box.width);
    if (resized && el.scrollLeft > 1) {
      const center = (el.scrollLeft + was.width / 2 - was.pad) / was.slideW;
      el.scrollLeft = Math.round(center * slideW + track.pad - box.width / 2);
    }
    onScroll();
    if (was && slideCount > was.slideCount) go({ slide: slideCount - 1 });
    else if (resized && goal.current) go(goal.current);
  }, [slideW, box.width, slideCount, ready]);

  useImperativeHandle(props.ref, () => ({
    showSlide: (i) => go({ slide: i }),
  }));

  // La foto que se edita se ve entera; al terminar, el lienzo vuelve a calzar en una diapositiva.
  const selCell = selection?.kind === "cell" ? cells[selection.index]?.bounds : undefined;
  const selLayer = selection?.kind === "layer" ? layers.find((l) => l.id === selection.id) : undefined;
  const selKey = selection ? (selection.kind === "cell" ? `c${selection.index}` : selection.id) : "";
  const wasEditing = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !ready) return;
    const b = selCell ?? (selLayer && layerBounds(selLayer));
    if (b) {
      wasEditing.current = true;
      setSnapping(false);
      go({ area: b });
      return;
    }
    if (!wasEditing.current) return;
    wasEditing.current = false;
    // Si se eligió otra diapositiva en el mapa, ya va en camino.
    if (!goal.current || !("slide" in goal.current)) go({ slide: currentSlide(el.scrollLeft, box.width, slideW, slideCount, track) });
    const timer = setTimeout(() => setSnapping(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [selKey, ready]);

  // ---- Toques
  const toCanvas = (clientX: number, clientY: number): Point => {
    const r = innerRef.current!.getBoundingClientRect();
    return { x: (clientX - r.left) / viewScale, y: (clientY - r.top) / viewScale };
  };
  const inside = ({ x, y }: Point) => x >= 0 && y >= 0 && x <= canvas.width && y <= canvas.height;
  const cellAt = (at: Point) => cells.findIndex((c) => pointInPolygon(c.points, at.x, at.y));

  const press = useRef<Point>({ x: 0, y: 0 });
  const tap = (clientX: number, clientY: number) => {
    const at = toCanvas(clientX, clientY);
    const cell = inside(at) ? cellAt(at) : -1;
    if (props.placing) return props.onPlace(cell >= 0 ? cell : null);
    if (!inside(at)) return props.onSelection(null);
    const l = layerAt(layers, at.x, at.y);
    if (l) return props.onSelection({ kind: "layer", id: l.id });
    if (cell < 0) return props.onSelection(null);
    if (photos[cell]) return props.onSelection({ kind: "cell", index: cell });
    props.onOpenEmpty(cell);
  };

  /**
   * Toque que Konva se queda: sobre la foto elegida frena el `touchstart`, así que no llega un clic.
   * Sin esto, no respondería una foto suelta que está encima de la elegida.
   */
  const held = useRef<Point | null>(null);
  const startTouch = (e: TouchEvent) => {
    const stage = stageRef.current;
    const at = stage?.getPointerPosition();
    // Los tiradores de una foto suelta no cuentan: son para arrastrarlos.
    const handle = at && stage?.getIntersection(at)?.hasName("_anchor");
    held.current = e.defaultPrevented && e.touches.length === 1 && !handle ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } : null;
  };
  const moveTouch = (e: TouchEvent) => {
    const from = held.current;
    const to = e.touches[0];
    if (from && to && Math.max(Math.abs(to.clientX - from.x), Math.abs(to.clientY - from.y)) >= DRAG_START) held.current = null;
  };
  const endTouch = () => {
    const at = held.current;
    held.current = null;
    if (at) tap(at.x, at.y);
  };

  const pinch = useRef<Pinch | null>(null);
  /** Lo que se estaba arrastrando con el primer dedo: se suelta mientras dura el gesto de dos. */
  const frozen = useRef<Konva.Node[]>([]);
  const freeze = () => {
    frozen.current = stageRef.current?.find((n: Konva.Node) => n.draggable()) ?? [];
    for (const n of frozen.current) {
      n.stopDrag();
      n.draggable(false);
    }
  };
  const startPinch = (e: TouchEvent) => {
    if (e.touches.length !== 2 || props.placing) return;
    const g = spread(e.touches);
    const at = toCanvas(g.mid.x, g.mid.y);
    // Sin nada elegido, el gesto elige la foto que hay entre los dedos.
    let slot = selection && (selection.kind === "layer" || photos[selection.index]) ? selection : null;
    if (!slot && inside(at)) {
      const l = layerAt(layers, at.x, at.y);
      const cell = cellAt(at);
      slot = l ? { kind: "layer", id: l.id } : photos[cell] ? { kind: "cell", index: cell } : null;
      if (slot) props.onSelection(slot);
    }
    if (!slot) return;
    pinch.current = {
      slot,
      photo: slot.kind === "cell" ? photos[slot.index] : undefined,
      layer: slot.kind === "layer" ? layers.find((l) => l.id === slot.id) : undefined,
      dist: g.dist,
      angle: g.angle,
      mid: at,
    };
  };
  const movePinch = (e: TouchEvent) => {
    const was = pinch.current;
    if (!was || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const g = spread(e.touches);
    const to = toCanvas(g.mid.x, g.mid.y);
    const k = g.dist / was.dist;
    if (was.slot.kind === "cell" && was.photo) {
      const b = cells[was.slot.index]?.bounds;
      if (!b) return;
      const rel = (q: Point) => ({ x: q.x - b.x, y: q.y - b.y });
      props.onPatchPhoto(was.slot.index, zoomPhoto(b, was.photo, was.photo.zoom * k, rel(was.mid), rel(to)));
    } else if (was.slot.kind === "layer" && was.layer) {
      const fit = layerFit(was.layer, p);
      const scale = Math.min(fit * LAYER_RANGE.max, Math.max(fit * LAYER_RANGE.min, was.layer.scale * k));
      props.onPatchLayer(was.slot.id, reshapeLayer(was.layer, scale, snapTurn(was.layer.rotation + g.angle - was.angle), was.mid, to));
    }
  };
  const endPinch = (e: TouchEvent) => {
    if (e.touches.length >= 2) return;
    pinch.current = null;
    for (const n of frozen.current) n.draggable(true);
    frozen.current = [];
  };
  // Oyentes nativos: React registra `touchmove` como pasivo y no dejaría frenar el desplazamiento.
  const gesture = useRef({ startTouch, moveTouch, endTouch, freeze, startPinch, movePinch, endPinch });
  gesture.current = { startTouch, moveTouch, endTouch, freeze, startPinch, movePinch, endPinch };
  useEffect(() => {
    const el = scrollRef.current!;
    const start = (e: TouchEvent) => {
      goal.current = null; // manda el dedo
      gesture.current.startTouch(e);
      if (e.touches.length !== 2) return;
      // Soltar lo que se arrastraba con un dedo guarda dónde quedó, y el gesto de dos parte de ahí.
      flushSync(() => gesture.current.freeze());
      gesture.current.startPinch(e);
    };
    const move = (e: TouchEvent) => {
      gesture.current.moveTouch(e);
      gesture.current.movePinch(e);
    };
    const end = (e: TouchEvent) => {
      gesture.current.endPinch(e);
      if (e.type === "touchend") gesture.current.endTouch();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, []);

  const px = 1 / viewScale;
  return (
    <div ref={areaRef} className="ph-stage-area" role="group" aria-label={`Lienzo: ${slideCount} ${slideCount === 1 ? "diapositiva" : "diapositivas"}`}>
      <div
        ref={scrollRef}
        className={`ph-scroller${snapping ? "" : " is-free"}`}
        onScroll={onScroll}
        onPointerDown={(e) => {
          if (e.isPrimary) press.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) <= CLICK_SLOP && tap(e.clientX, e.clientY)}
      >
        {ready && (
          <div className="ph-track" style={{ width: slideW * slideCount + 2 * track.pad, paddingInline: track.pad }}>
            <div ref={innerRef} className="ph-track-inner" style={{ height: stageH }}>
              {Array.from({ length: slideCount }, (_, i) => (
                <span key={i} className="ph-snap" style={{ left: i * slideW, width: slideW }} aria-hidden="true" />
              ))}
              <div className="ph-stage" style={{ left: from * slideW }}>
                <Stage ref={stageRef} width={count * slideW} height={stageH} x={-from * slideW} scaleX={viewScale} scaleY={viewScale} listening={selection !== null}>
                  <KLayer>
                    <KRect x={drawn.x} width={drawn.width} height={drawn.height} fill={BACKGROUND} listening={false} />
                    {cells.map(
                      (cell, i) =>
                        near(cell.bounds) && (
                          <CellNode
                            key={`${props.templateId}-${i}`}
                            cell={cell}
                            radius={props.radius}
                            photo={photos[i]}
                            colorKey={colorKey}
                            selected={same(selection, { kind: "cell", index: i })}
                            listening={same(selection, { kind: "cell", index: i })}
                            selectColor={CANVAS.seam}
                            viewScale={viewScale}
                            onSelect={() => undefined}
                            onPhotoChange={(patch) => props.onPatchPhoto(i, patch)}
                          />
                        ),
                    )}
                    {layers.map(
                      (l) =>
                        (near(layerBounds(l)) || same(selection, { kind: "layer", id: l.id })) && (
                          <LayerNode
                            key={l.id}
                            layer={l}
                            colorKey={colorKey}
                            selected={same(selection, { kind: "layer", id: l.id })}
                            listening={same(selection, { kind: "layer", id: l.id })}
                            framed={false}
                            onSelect={() => undefined}
                            onChange={(patch) => props.onPatchLayer(l.id, patch)}
                          />
                        ),
                    )}
                    {selLayer && <LayerFrame key={selLayer.id} layerId={selLayer.id} color={CANVAS.seam} touch />}
                  </KLayer>
                  <KLayer listening={false}>
                    {hasCredits(credits) && <Shape sceneFunc={(ctx) => drawCredits(ctx._context, credits, p.width, p.height, slideCount, 0)} />}
                    {Array.from({ length: count - 1 }, (_, i) => (from + i + 1) * p.width).map((x) => (
                      <Group key={x}>
                        <Line points={[x, 0, x, canvas.height]} stroke={CANVAS.seamUnder} strokeWidth={4 * px} />
                        <Line points={[x, 0, x, canvas.height]} stroke={CANVAS.seam} strokeWidth={2 * px} dash={[7 * px, 5 * px]} />
                      </Group>
                    ))}
                    {props.placing &&
                      cells.map(
                        (cell, i) =>
                          near(cell.bounds) && (
                            <Shape
                              key={i}
                              sceneFunc={(ctx, shape) => {
                                tracePolygon(ctx, cell.points, props.radius);
                                ctx.fillStrokeShape(shape);
                              }}
                              fill="rgba(247, 168, 16, 0.16)"
                              stroke={CANVAS.seam}
                              strokeWidth={2 * px}
                            />
                          ),
                      )}
                  </KLayer>
                </Stage>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
