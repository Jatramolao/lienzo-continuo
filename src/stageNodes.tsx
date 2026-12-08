// Nodos de Konva del lienzo: una celda de plantilla con su foto y una foto libre (capa).
// Los usan el editor de escritorio y la vista de teléfono.
import { useEffect, useRef } from "react";
import { Group, Image as KImage, Rect as KRect, Shape, Text, Transformer } from "react-konva";
import type Konva from "konva";
import { MAX_CELL_ZOOM, focusFromOffset, photoRectInCell, tracePolygon, type Cell, type Layer, type Photo } from "./geometry.ts";
import { getImage } from "./images.ts";

/** Fondo del lienzo; forma parte de las imágenes exportadas. */
export const BACKGROUND = "#f8fafc";
// Colores que dibuja Konva (no lee variables CSS). Ninguno se exporta salvo el fondo.
export const CANVAS = {
  seam: "#F2A93B",
  seamUnder: "rgba(26, 21, 18, 0.28)",
  empty: "#E3E7E5",
  emptyMark: "#97A09C",
  outline: "rgba(26, 21, 18, 0.14)",
  select: "#FFFFFF",
  selectUnder: "rgba(26, 21, 18, 0.6)",
};

/**
 * Copia reducida de la foto para dibujarla en el editor; null si ya no está en el registro.
 * Con un Look elegido devuelve la copia con color (la última lista, aunque se esté recalculando), y si no hay, la original.
 */
export function previewOf(imageId: string | undefined, colorKey: string | null): ImageBitmap | null {
  const e = imageId ? getImage(imageId) : undefined;
  if (!e) return null;
  if (colorKey && e.graded) return e.graded.bitmap;
  return e.preview;
}

export function CellNode({
  cell,
  radius,
  photo,
  colorKey,
  selected,
  viewScale,
  onSelect,
  onPhotoChange,
  lockUntilSelected = false,
}: {
  cell: Cell;
  radius: number;
  photo: Photo | undefined;
  colorKey: string | null;
  selected: boolean;
  viewScale: number;
  onSelect: () => void;
  onPhotoChange: (patch: Partial<Photo>) => void;
  /** En el teléfono la foto solo se arrastra después de tocarla: antes, deslizar recorre el carrusel. */
  lockUntilSelected?: boolean;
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
            draggable={!lockUntilSelected || selected}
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

export function LayerNode({
  layer,
  colorKey,
  selected,
  onSelect,
  onChange,
  lockUntilSelected = false,
}: {
  layer: Layer;
  colorKey: string | null;
  selected: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<Layer>) => void;
  lockUntilSelected?: boolean;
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
        draggable={!lockUntilSelected || selected}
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
