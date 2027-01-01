// Créditos de moda: modelo, fotografía, diseño y evento, impresos en la última diapositiva.
// La posición y el tamaño se calculan aquí (puro) y los usan por igual la vista previa (Konva)
// y la exportación (Canvas 2D), así el archivo final coincide con lo que se ve.

export interface Credits {
  model: string;
  photo: string;
  design: string;
  event: string;
  /** Texto claro con sombra (sobre foto) u oscuro (sobre fondo claro). */
  tone: "light" | "dark";
}

export const EMPTY_CREDITS: Credits = { model: "", photo: "", design: "", event: "", tone: "light" };

export const CREDIT_FIELDS: { key: keyof Omit<Credits, "tone">; label: string; placeholder: string }[] = [
  { key: "model", label: "Modelo", placeholder: "@modelo" },
  { key: "photo", label: "Foto", placeholder: "@fotografo" },
  { key: "design", label: "Diseño", placeholder: "Marca o diseñador" },
  { key: "event", label: "Evento", placeholder: "Pasarela, temporada" },
];

/** Líneas a imprimir, en orden; omite los campos vacíos. */
export function creditLines(c: Credits): { label: string; value: string }[] {
  return CREDIT_FIELDS.flatMap((f) => {
    const value = c[f.key].trim();
    return value ? [{ label: f.label.toUpperCase(), value }] : [];
  });
}

export interface CreditLayout {
  /** Esquina inferior izquierda del bloque, en px del lienzo continuo. */
  x: number;
  baseline: number[];
  fontSize: number;
  /** Ancho de la columna de etiquetas. */
  labelWidth: number;
}

/**
 * Bloque abajo a la izquierda de la última diapositiva, con un margen del 5 % del ancho.
 * El cuerpo de letra es proporcional al ancho de la diapositiva (24 px a 1080).
 */
export function creditLayout(lines: number, slideWidth: number, slideHeight: number, slideCount: number): CreditLayout {
  const fontSize = Math.round(slideWidth * 0.022);
  const lineHeight = fontSize * 1.55;
  const margin = slideWidth * 0.05;
  const x = (slideCount - 1) * slideWidth + margin;
  const last = slideHeight - margin;
  const baseline = Array.from({ length: lines }, (_, i) => last - (lines - 1 - i) * lineHeight);
  return { x, baseline, fontSize, labelWidth: fontSize * 5.2 };
}

export const CREDIT_FONT_LABEL = '"IBM Plex Mono", ui-monospace, monospace';
export const CREDIT_FONT_VALUE = '"Syne Variable", system-ui, sans-serif';

function creditColors(tone: Credits["tone"]): { fill: string; shadow: string | null } {
  return tone === "light" ? { fill: "#ffffff", shadow: "rgba(0, 0, 0, 0.55)" } : { fill: "#141414", shadow: null };
}

/** Dibuja los créditos en un contexto 2D cuya ventana empieza en `offsetX` del lienzo. */
export function drawCredits(
  ctx: CanvasRenderingContext2D,
  c: Credits,
  slideWidth: number,
  slideHeight: number,
  slideCount: number,
  offsetX: number,
  /** Escala ya aplicada al contexto: el canvas no la aplica al difuminado de la sombra. */
  factor = 1,
): void {
  const lines = creditLines(c);
  if (!lines.length) return;
  const l = creditLayout(lines.length, slideWidth, slideHeight, slideCount);
  const { fill, shadow } = creditColors(c.tone);
  ctx.save();
  ctx.fillStyle = fill;
  if (shadow) {
    ctx.shadowColor = shadow;
    ctx.shadowBlur = l.fontSize * 0.6 * factor;
  }
  ctx.textBaseline = "alphabetic";
  lines.forEach((line, i) => {
    ctx.font = `500 ${Math.round(l.fontSize * 0.72)}px ${CREDIT_FONT_LABEL}`;
    ctx.fillText(line.label, l.x - offsetX, l.baseline[i]!);
    ctx.font = `500 ${l.fontSize}px ${CREDIT_FONT_VALUE}`;
    ctx.fillText(line.value, l.x - offsetX + l.labelWidth, l.baseline[i]!);
  });
  ctx.restore();
}

export function hasCredits(c: Credits): boolean {
  return creditLines(c).length > 0;
}

export function parseCredits(raw: unknown): Credits {
  if (!raw || typeof raw !== "object") return EMPTY_CREDITS;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 80) : "");
  return { model: str(r.model), photo: str(r.photo), design: str(r.design), event: str(r.event), tone: r.tone === "dark" ? "dark" : "light" };
}
