// Tipos que comparten las piezas del escritorio. El estado vive en App: aquí solo se describe.
import type { Slot } from "../arrange.ts";

/** Lo elegido en el lienzo: una celda de la plantilla o una foto suelta. */
export type Selection = Slot | null;

/** Nombres de las teclas según el computador. */
const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
export const KEY_MOD = mac ? "⌘" : "Ctrl";
export const KEY_DELETE = mac ? "⌫" : "Supr";

/** Tipo con que viaja una foto al arrastrarla dentro de la app (no es un archivo). */
export const SLOT_MIME = "application/x-gafu-foto";

/** Una foto que se arrastra dentro de la app; `null` si lo que llega es otra cosa. */
export function readSlot(data: DataTransfer): Slot | null {
  try {
    const v: unknown = JSON.parse(data.getData(SLOT_MIME));
    if (!v || typeof v !== "object") return null;
    const s = v as Record<string, unknown>;
    if (s.kind === "cell" && Number.isInteger(s.index) && (s.index as number) >= 0) return { kind: "cell", index: s.index as number };
    if (s.kind === "layer" && typeof s.id === "string") return { kind: "layer", id: s.id };
  } catch {
    /* no era una foto de la app */
  }
  return null;
}

export const sameSlot = (a: Slot | null, b: Slot | null) =>
  a?.kind === "cell" ? b?.kind === "cell" && a.index === b.index : a?.kind === "layer" && b?.kind === "layer" && a.id === b.id;
