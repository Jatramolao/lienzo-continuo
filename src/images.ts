// Registro de imágenes. Dueño de la decodificación y de la vida de cada foto.
//
// El editor trabaja con una copia reducida (`preview`) y el original (`file`) solo se decodifica al
// exportar, de uno en uno. Así la memoria de píxeles que mantiene el editor no depende de la
// resolución de la cámara: una foto de 12 Mpx ocuparía ~48 MB decodificada, y su copia de edición
// unos 11 MB. Las dimensiones que usa el resto de la app (`naturalWidth/Height`) son siempre las del
// original; la copia reducida conserva la proporción, así que se dibuja con el mismo encuadre.

/** Lado mayor, en px, de la copia de edición. Solo afecta a la vista previa, no a la exportación. */
export const EDIT_MAX_SIDE = 1920;

/** Tamaño de la copia de edición: reduce a `maxSide` el lado mayor, sin ampliar nunca. */
export function editSize(width: number, height: number, maxSide: number = EDIT_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export interface ImageEntry {
  id: string;
  /** Archivo original; no se decodifica hasta exportar. */
  file: File;
  /** Copia reducida para editar. */
  preview: ImageBitmap;
  /** Dimensiones del original, con la orientación EXIF ya aplicada. */
  naturalWidth: number;
  naturalHeight: number;
  /** Hasta que el estado de la app la referencia, `retainOnly` no la libera. */
  claimed: boolean;
  /** Copia de edición con color (solo la de los últimos ajustes pedidos; `key` = settingsKey). */
  graded?: { key: string; bitmap: ImageBitmap };
}

/**
 * Libera una copia un momento después: el lienzo puede tener pendiente un cuadro que todavía la dibuja,
 * y dibujar una copia liberada es un error que deja ese cuadro a medias.
 */
function retire(bitmap: ImageBitmap): void {
  setTimeout(() => bitmap.close(), 300);
}

function release(e: ImageEntry): void {
  retire(e.preview);
  if (e.graded) retire(e.graded.bitmap);
  entries.delete(e.id);
}

/**
 * Área máxima, en px, de un lienzo en Safari de iPhone (4096×4096). Al pasar por el motor de color la
 * foto se dibuja en un lienzo de su tamaño, así que en alta resolución no se decodifica por encima.
 */
export const MAX_CANVAS_AREA = 16_777_216;

/** Reduce `size` hasta que quepa en `maxArea`, conservando la proporción; nunca amplía. */
export function capArea(size: { width: number; height: number }, maxArea: number): { width: number; height: number } {
  const scale = Math.min(1, Math.sqrt(maxArea / (size.width * size.height)));
  if (scale === 1) return size;
  return { width: Math.max(1, Math.floor(size.width * scale)), height: Math.max(1, Math.floor(size.height * scale)) };
}

/** Guarda la copia con color de una foto; reemplaza (y libera) la anterior. */
export function setGraded(id: string, key: string, bitmap: ImageBitmap): void {
  const e = entries.get(id);
  if (!e) {
    bitmap.close();
    return;
  }
  if (e.graded) retire(e.graded.bitmap);
  e.graded = { key, bitmap };
}

const entries = new Map<string, ImageEntry>();

export function getImage(id: string): ImageEntry | undefined {
  return entries.get(id);
}

/** Abre un archivo: lo decodifica una vez, guarda una copia reducida y descarta la decodificación completa. */
export async function importImage(file: File): Promise<ImageEntry> {
  const full = await createImageBitmap(file, { imageOrientation: "from-image" });
  // Se leen antes de cerrar: un ImageBitmap cerrado informa 0×0.
  const naturalWidth = full.width;
  const naturalHeight = full.height;
  const { width, height } = editSize(naturalWidth, naturalHeight);
  const reduce = width !== naturalWidth || height !== naturalHeight;
  let preview = full;
  try {
    if (reduce) preview = await createImageBitmap(full, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
  } finally {
    // Si ya era pequeña, la decodificación completa es la propia copia de edición y se conserva.
    if (reduce) full.close();
  }
  const entry: ImageEntry = {
    id: crypto.randomUUID(),
    file,
    preview,
    naturalWidth,
    naturalHeight,
    claimed: false,
  };
  entries.set(entry.id, entry);
  return entry;
}

/** Marca imágenes como referenciadas por el estado: desde ahí `retainOnly` puede liberarlas. */
export function claimImages(ids: Iterable<string>): void {
  for (const id of ids) {
    const e = entries.get(id);
    if (e) e.claimed = true;
  }
}

/** Libera las imágenes ya reclamadas que el estado dejó de referenciar. */
export function retainOnly(used: ReadonlySet<string>): void {
  for (const [id, e] of entries) {
    if (e.claimed && !used.has(id)) release(e);
  }
}

/** Libera imágenes importadas que no llegaron a usarse (por ejemplo, si la operación falló a medias). */
export function discardImages(ids: Iterable<string>): void {
  for (const id of ids) {
    const e = entries.get(id);
    if (e && !e.claimed) release(e);
  }
}

/**
 * Decodifica el original. Si se indica `size` y es menor que el original, se reduce al decodificar
 * (con remuestreo de calidad alta) a ese tamaño en px: la exportación pide exactamente lo que va a
 * dibujar, así no decodifica ni retiene píxeles que descartaría después. El tamaño se expresa con la
 * orientación EXIF ya aplicada y debe conservar la proporción del original.
 * `maxArea` pone un techo a los píxeles decodificados, también cuando se usaría el original completo.
 * Quien lo llama debe cerrar el bitmap al terminar.
 */
export async function decodeOriginal(id: string, size?: { width: number; height: number }, maxArea = Infinity): Promise<ImageBitmap> {
  const e = entries.get(id);
  if (!e) throw new Error("La foto ya no está disponible");
  const options: ImageBitmapOptions = { imageOrientation: "from-image" };
  const natural = { width: e.naturalWidth, height: e.naturalHeight };
  const wanted = size && size.width < natural.width && size.height < natural.height ? size : natural;
  const target = capArea(wanted, maxArea);
  if (target !== natural) {
    options.resizeWidth = Math.max(1, Math.ceil(target.width));
    options.resizeHeight = Math.max(1, Math.ceil(target.height));
    options.resizeQuality = "high";
  }
  return createImageBitmap(e.file, options);
}
