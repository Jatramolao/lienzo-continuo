import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, zipFiles } from "./zip.ts";

const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);

/** Lee el .zip como lo hace un descompresor: del final al directorio y de ahí a cada archivo. */
function read(zip: Uint8Array) {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50, "firma del final");
  const count = v.getUint16(end + 10, true);
  assert.equal(v.getUint16(end + 8, true), count);
  const start = v.getUint32(end + 16, true);
  assert.equal(start + v.getUint32(end + 12, true), end, "el directorio termina donde empieza el final");

  const files = [];
  let at = start;
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(at, true), 0x02014b50, "firma del directorio");
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    assert.equal(v.getUint32(local, true), 0x04034b50, "firma local");
    // Versión, banderas, método, fecha, CRC, tamaños y largo del nombre: iguales en las dos cabeceras.
    assert.deepEqual(zip.slice(local + 4, local + 30), zip.slice(at + 6, at + 32));
    const size = v.getUint32(local + 22, true);
    const data = zip.slice(local + 30 + nameLength, local + 30 + nameLength + size);
    assert.equal(v.getUint32(local + 14, true), crc32(data));
    files.push({
      name: text(zip.slice(at + 46, at + 46 + nameLength)),
      data,
      flags: v.getUint16(local + 6, true),
      method: v.getUint16(local + 8, true),
      time: v.getUint16(local + 10, true),
      date: v.getUint16(local + 12, true),
    });
    at += 46 + nameLength;
  }
  assert.equal(at, end);
  return files;
}

test("crc32 da los valores conocidos", () => {
  assert.equal(crc32(bytes("123456789")), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
});

test("zipFiles guarda cada archivo sin comprimir, en orden y con su contenido intacto", () => {
  const binary = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) & 0xff);
  const files = read(
    zipFiles([
      { name: "gafu_01.jpg", data: binary },
      { name: "gafu_02.jpg", data: bytes("dos") },
      { name: "gafu_03.jpg", data: new Uint8Array() },
    ]),
  );
  assert.deepEqual(files.map((f) => f.name), ["gafu_01.jpg", "gafu_02.jpg", "gafu_03.jpg"]);
  assert.ok(files.every((f) => f.method === 0));
  assert.deepEqual(files[0]!.data, binary);
  assert.equal(text(files[1]!.data), "dos");
  assert.equal(files[2]!.data.length, 0);
});

test("zipFiles marca los nombres como UTF-8 y mide el nombre en bytes", () => {
  const [f] = read(zipFiles([{ name: "diseño_ñandú.jpg", data: bytes("x") }]));
  assert.equal(f!.name, "diseño_ñandú.jpg");
  assert.equal(f!.flags, 1 << 11);
});

test("zipFiles escribe la fecha en formato MS-DOS y no se rompe antes de 1980", () => {
  const [f] = read(zipFiles([{ name: "a", data: bytes("a") }], new Date(2026, 11, 31, 23, 58, 41)));
  assert.equal(f!.date, ((2026 - 1980) << 9) | (12 << 5) | 31);
  assert.equal(f!.time, (23 << 11) | (58 << 5) | 20);
  const [old] = read(zipFiles([{ name: "a", data: bytes("a") }], new Date(1970, 0, 2)));
  assert.equal(old!.date, (1 << 5) | 1);
});

test("zipFiles sin archivos es un .zip vacío válido", () => {
  assert.equal(zipFiles([]).length, 22);
  assert.deepEqual(read(zipFiles([])), []);
});

test("zipFiles respeta los datos que son una vista de un buffer mayor", () => {
  const [f] = read(zipFiles([{ name: "a", data: bytes("__hola__").subarray(2, 6) }]));
  assert.equal(text(f!.data), "hola");
});
