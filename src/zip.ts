// Un .zip mínimo, sin dependencias: los JPG ya vienen comprimidos, así que se guardan tal cual
// (método 0). Sin ZIP64: basta y sobra para 20 diapositivas (el límite es 4 GB y 65 535 archivos).

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Fecha y hora en el formato de MS-DOS: hora local, pasos de 2 segundos, desde 1980. */
function dosDateTime(d: Date): { date: number; time: number } {
  const year = d.getFullYear();
  if (!(year >= 1980)) return { date: (1 << 5) | 1, time: 0 };
  return {
    date: (Math.min(year - 1980, 127) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
  };
}

const LOCAL = 30;
const CENTRAL = 46;
const END = 22;
const VERSION = 20;
const UTF8_NAME = 1 << 11;

export function zipFiles(files: ZipEntry[], date: Date = new Date()): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const entries = files.map((f) => ({ name: encoder.encode(f.name), data: f.data, crc: crc32(f.data), offset: 0 }));
  const size = entries.reduce((n, e) => n + LOCAL + CENTRAL + 2 * e.name.length + e.data.length, END);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  const stamp = dosDateTime(date);
  let at = 0;

  // Los campos que la cabecera local y el directorio central comparten, en el mismo orden (26 bytes).
  const common = (start: number, e: (typeof entries)[number]) => {
    view.setUint16(start, VERSION, true);
    view.setUint16(start + 2, UTF8_NAME, true);
    view.setUint16(start + 4, 0, true); // método 0: sin compresión
    view.setUint16(start + 6, stamp.time, true);
    view.setUint16(start + 8, stamp.date, true);
    view.setUint32(start + 10, e.crc, true);
    view.setUint32(start + 14, e.data.length, true);
    view.setUint32(start + 18, e.data.length, true);
    view.setUint16(start + 22, e.name.length, true);
    view.setUint16(start + 24, 0, true); // sin campo extra
  };

  for (const e of entries) {
    e.offset = at;
    view.setUint32(at, 0x04034b50, true);
    common(at + 4, e);
    out.set(e.name, at + LOCAL);
    out.set(e.data, at + LOCAL + e.name.length);
    at += LOCAL + e.name.length + e.data.length;
  }

  const central = at;
  for (const e of entries) {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, VERSION, true);
    common(at + 6, e);
    // Comentario, disco y atributos quedan en 0.
    view.setUint32(at + 42, e.offset, true);
    out.set(e.name, at + CENTRAL);
    at += CENTRAL + e.name.length;
  }

  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, entries.length, true);
  view.setUint16(at + 10, entries.length, true);
  view.setUint32(at + 12, at - central, true);
  view.setUint32(at + 16, central, true);
  return out;
}
