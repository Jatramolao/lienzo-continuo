# Motor de color

Copiado de `Jatramolao/editorial-color-grades` (6 dic 2026): `processor.ts`, `presets.ts`, `looks.ts`, `blur.ts` y `optics.ts` sin cambios de lógica (se quitó `applyLibra`, descartada). `processor.reference.json` es la misma huella de referencia que en ese repo: si las pruebas pasan, el port da exactamente los mismos píxeles.

- `pipeline.ts`: aplica un Look a una imagen (preset + intensidad en el Worker, luego Orton y Halación, luego grano).
- `grain.ts`: grano determinista (misma foto, mismo grano), sin `Math.random`.
- `worker.ts`: corre `applyPreset` + `blendPixels` fuera del hilo principal.

⛔ Nunca usar `ctx.filter`: iOS no lo soporta. Todo desenfoque pasa por `blur.ts`.
