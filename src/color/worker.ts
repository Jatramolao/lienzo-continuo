/// <reference lib="webworker" />
import { applyPreset, blendPixels } from "./processor.ts";
import type { PresetId } from "./presets.ts";

export interface GradeRequest {
  id: number;
  buffer: ArrayBuffer;
  width: number;
  height: number;
  preset: PresetId;
  intensity: number;
}

self.onmessage = (e: MessageEvent<GradeRequest>) => {
  const { id, buffer, width, height, preset, intensity } = e.data;
  try {
    const src = new Uint8ClampedArray(buffer);
    const processed = new Uint8ClampedArray(src.length);
    applyPreset(src, processed, preset, width, height);
    const out = intensity >= 100 ? processed : blendPixels(src, processed, intensity);
    self.postMessage({ id, buffer: out.buffer, width, height }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
