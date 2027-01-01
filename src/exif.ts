// Escribe la hora de captura en un JPG. La galería del teléfono ordena por esa fecha: con un segundo
// de diferencia entre diapositivas, quedan en el orden del carrusel aunque lleguen todas juntas.

const pad = (n: number, size = 2) => String(n).padStart(size, "0");

/** "AAAA:MM:DD HH:MM:SS" en hora local, como lo pide EXIF. */
function exifDate(d: Date): string {
  return `${pad(d.getFullYear(), 4)}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Diferencia con UTC: "-03:00". */
function exifOffset(d: Date): string {
  const min = -d.getTimezoneOffset();
  return `${min < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(min) / 60))}:${pad(Math.abs(min) % 60)}`;
}

/** Segmento APP1 con las fechas y nada más. */
function exifSegment(taken: Date): Uint8Array {
  const date = exifDate(taken) + "\0";
  const offset = exifOffset(taken) + "\0";
  const IFD0 = 8;
  const EXIF = IFD0 + 2 + 2 * 12 + 4;
  const TEXT = EXIF + 2 + 6 * 12 + 4;
  const tiff = new Uint8Array(TEXT + date.length * 3 + offset.length * 3);
  const view = new DataView(tiff.buffer);
  const ascii = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) tiff[at + i] = s.charCodeAt(i);
  };
  let text = TEXT;
  const tag = (at: number, id: number, type: number, count: number) => {
    view.setUint16(at, id, true);
    view.setUint16(at + 2, type, true);
    view.setUint32(at + 4, count, true);
  };
  const textTag = (at: number, id: number, value: string) => {
    tag(at, id, 2, value.length);
    view.setUint32(at + 8, text, true);
    ascii(text, value);
    text += value.length;
  };

  ascii(0, "II*");
  view.setUint32(4, IFD0, true);
  view.setUint16(IFD0, 2, true);
  textTag(IFD0 + 2, 0x0132, date); // DateTime
  tag(IFD0 + 14, 0x8769, 4, 1); // ubicación del bloque Exif
  view.setUint32(IFD0 + 22, EXIF, true);
  view.setUint16(EXIF, 6, true);
  tag(EXIF + 2, 0x9000, 7, 4); // ExifVersion
  ascii(EXIF + 10, "0232");
  textTag(EXIF + 14, 0x9003, date); // DateTimeOriginal
  textTag(EXIF + 26, 0x9004, date); // DateTimeDigitized
  textTag(EXIF + 38, 0x9010, offset); // OffsetTime
  textTag(EXIF + 50, 0x9011, offset); // OffsetTimeOriginal
  textTag(EXIF + 62, 0x9012, offset); // OffsetTimeDigitized

  const out = new Uint8Array(10 + tiff.length);
  out.set([0xff, 0xe1, (tiff.length + 8) >> 8, (tiff.length + 8) & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]); // "Exif\0\0"
  out.set(tiff, 10);
  return out;
}

/** El mismo JPG con su hora de captura; los píxeles no se tocan. Si no es un JPG, vuelve igual. */
export function withCaptureTime(jpg: Uint8Array, taken: Date): Uint8Array {
  if (jpg[0] !== 0xff || jpg[1] !== 0xd8) return jpg;
  const head: Uint8Array[] = [jpg.subarray(0, 2)];
  let at = 2;
  let placed = false;
  // Recorre los segmentos APP: la fecha va después de JFIF y reemplaza al Exif que escriba el navegador.
  while (at + 4 <= jpg.length && jpg[at] === 0xff && jpg[at + 1]! >= 0xe0 && jpg[at + 1]! <= 0xef) {
    const end = at + 2 + ((jpg[at + 2]! << 8) | jpg[at + 3]!);
    const isJfif = jpg[at + 1] === 0xe0;
    const isExif = jpg[at + 1] === 0xe1 && String.fromCharCode(...jpg.subarray(at + 4, at + 8)) === "Exif";
    if (!isJfif && !placed) {
      head.push(exifSegment(taken));
      placed = true;
    }
    if (!isExif) head.push(jpg.subarray(at, end));
    at = end;
  }
  if (!placed) head.push(exifSegment(taken));
  const parts = [...head, jpg.subarray(at)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of parts) {
    out.set(p, to);
    to += p.length;
  }
  return out;
}

let lastTaken = 0;

/**
 * Una hora por diapositiva, con un segundo entre una y otra, que termina ahora. Nunca se cruza con la
 * tanda anterior: exportar dos veces seguidas no mezcla los dos carruseles en la galería.
 */
export function captureTimes(count: number, now = Date.now()): Date[] {
  const end = Math.floor(now / 1000);
  const first = Math.max(end - count + 1, lastTaken + 1);
  lastTaken = first + count - 1;
  return Array.from({ length: count }, (_, i) => new Date((first + i) * 1000));
}
