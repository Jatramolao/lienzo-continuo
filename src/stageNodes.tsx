// Nodos de Konva del lienzo: una celda de plantilla con su foto y una foto libre (capa).
// Los usan el editor de escritorio y la vista de teléfono.
import { useEffect, useRef } from "react";
import { Group, Image as KImage, Rect as KRect, Shape, Text, Transformer } from "react-konva";
import type Konva from "konva";
import { focusFromOffset, photoRectInCell, tracePolygon, type Cell, type Layer, type Photo } from "./geometry.ts";
import { getImage } from "./images.ts";

/** Fondo del lienzo; forma parte de las imágenes exportadas. */
export const BACKGROUND = "#ffffff";
// Colores que dibuja Konva (no lee variables CSS). Ninguno se exporta salvo el fondo.
export const CANVAS = {
  seam: "#F7A810",
  seamUnder: "rgba(0, 0, 0, 0.28)",
  empty: "#E6E6E6",
  emptyMark: "#999999",
  outline: "rgba(0, 0, 0, 0.14)",
  select: "#FFFFFF",
  selectUnder: "rgba(0, 0, 0, 0.6)",
};

/**
 * Copia reducida de la foto para dibujarla en el editor; null si ya no está en el registro.
 * Con un Look elegido devuelve la copia con color (la última lista, aunque se esté recalculando), y si no hay, la original.
 */
function previewOf(imageId: string | undefined, colorKey: string | null): ImageBitmap | null {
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
  listening = true,
  onOpenEmpty,
  selectColor = CANVAS.select,
}: {
  cell: Cell;
  radius: number;
  photo: Photo | undefined;
  colorKey: string | null;
  selected: boolean;
  viewScale: number;
  onSelect: () => void;
  onPhotoChange: (patch: Partial<Photo>) => void;
  /** En el teléfono solo responde la foto elegida: sobre las demás, deslizar recorre el carrusel. */
  listening?: boolean;
  /** Clic en un espacio vacío: el escritorio abre ahí el selector de archivos. */
  onOpenEmpty?: () => void;
  selectColor?: string;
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
    <Group x={rect.x} y={rect.y} listening={listening}>
      <Group clipFunc={trace}>
        <KRect
          name={photo ? undefined : "empty"}
          width={rect.width}
          height={rect.height}
          fill={CANVAS.empty}
          onMouseDown={onSelect}
          onTouchStart={onSelect}
          onClick={photo ? undefined : onOpenEmpty}
          onTap={photo ? undefined : onOpenEmpty}
        />
        {photo && image && p && (
          <KImage
            image={image}
            x={p.x}
            y={p.y}
            width={p.width}
            height={p.height}
            draggable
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
          <Shape sceneFunc={outline} stroke={selectColor} strokeWidth={2.5 / viewScale} listening={false} />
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
  listening = true,
  framed = true,
}: {
  layer: Layer;
  colorKey: string | null;
  selected: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<Layer>) => void;
  listening?: boolean;
  /** Con `false` no dibuja los tiradores: quien la usa pone un `LayerFrame` más arriba. */
  framed?: boolean;
}) {
  const image = previewOf(layer.imageId, colorKey);
  if (!image) return null;
  return (
    <>
      <KImage
        id={layer.id}
        image={image}
        x={layer.x}
        y={layer.y}
        width={layer.naturalWidth}
        height={layer.naturalHeight}
        scaleX={layer.scale}
        scaleY={layer.scale}
        rotation={layer.rotation}
        draggable
        listening={listening}
        onMouseDown={onSelect}
        onTouchStart={onSelect}
        onDragEnd={(e) => onChange({ x: e.target.x(), y: e.target.y() })}
        onTransformEnd={(e) => {
          const n = e.target;
          onChange({ x: n.x(), y: n.y(), scale: n.scaleX(), rotation: n.rotation() });
        }}
      />
      {selected && framed && <LayerFrame layerId={layer.id} />}
    </>
  );
}

/** Tiradores para escalar y girar una foto suelta. `touch`: esquinas más grandes y sin giro, que va con dos dedos. */
export function LayerFrame({ layerId, color = CANVAS.select, touch = false }: { layerId: string; color?: string; touch?: boolean }) {
  const ref = useRef<Konva.Transformer>(null);
  useEffect(() => {
    const node = ref.current?.getStage()?.findOne(`#${layerId}`);
    if (!node) return;
    ref.current!.nodes([node]);
    ref.current!.getLayer()?.batchDraw();
  }, [layerId]);
  return (
    <Transformer
      ref={ref}
      keepRatio
      rotateEnabled={!touch}
      anchorStyleFunc={touch ? (anchor: Konva.Rect) => anchor.hitStrokeWidth(30) : undefined}
      enabledAnchors={["top-left", "top-right", "bottom-left", "bottom-right"]}
      borderStroke={color}
      borderStrokeWidth={2}
      anchorStroke={CANVAS.selectUnder}
      anchorFill={color}
      anchorSize={touch ? 14 : 11}
      anchorCornerRadius={2}
    />
  );
}
