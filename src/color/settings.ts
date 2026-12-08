// Ajustes de color del carrusel: un Look de partida y lo que el usuario cambie encima.
// Puro (sin DOM): lo usan la interfaz, la exportación y las pruebas.
import { LOOKS, type LookId } from "./looks.ts";
import type { GrainLevel } from "./presets.ts";

export interface ColorSettings {
  lookId: LookId;
  /** Mezcla del preset sobre la foto, 0–100. */
  intensity: number;
  grain: GrainLevel;
  /** Brillo difuso (Orton), 0–100. */
  orton: number;
  /** Halo cálido en las luces (halación), 0–100. */
  halation: number;
}

export const GRAIN_OPTIONS: { id: GrainLevel; name: string }[] = [
  { id: "none", name: "Sin" },
  { id: "fine", name: "Fino" },
  { id: "medium", name: "Medio" },
  { id: "heavy", name: "Fuerte" },
];

export function settingsFromLook(lookId: LookId): ColorSettings {
  const l = LOOKS.find((x) => x.id === lookId)!;
  return { lookId, intensity: l.intensity, grain: l.grain, orton: l.orton, halation: l.halation };
}

/** Clave estable: dos ajustes iguales dan la misma clave (sirve para la caché de copias con color). */
export function settingsKey(s: ColorSettings): string {
  return `${s.lookId}|${s.intensity}|${s.grain}|${s.orton}|${s.halation}`;
}

/** True si los ajustes son los del Look tal cual. */
export function isLookDefault(s: ColorSettings): boolean {
  return settingsKey(s) === settingsKey(settingsFromLook(s.lookId));
}

const clamp100 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : null);

/** Valida lo guardado en localStorage; devuelve null si no sirve. */
export function parseSettings(raw: unknown): ColorSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!LOOKS.some((l) => l.id === r.lookId)) return null;
  if (!GRAIN_OPTIONS.some((g) => g.id === r.grain)) return null;
  const intensity = clamp100(r.intensity), orton = clamp100(r.orton), halation = clamp100(r.halation);
  if (intensity === null || orton === null || halation === null) return null;
  return { lookId: r.lookId as LookId, intensity, grain: r.grain as GrainLevel, orton, halation };
}
