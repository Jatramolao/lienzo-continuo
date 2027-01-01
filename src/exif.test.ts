import { test } from "node:test";
import assert from "node:assert/strict";
import { captureTimes, withCaptureTime } from "./exif.ts";

const seg = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const JFIF = seg(0xe0, text("JFIF\0"));
const REST = [...seg(0xdb, [1, 2, 3]), 0xff, 0xda, 9, 9, 0xff, 0xd9];
const taken = new Date(2027, 0, 1, 14, 2, 5);
const asText = (b: Uint8Array) => String.fromCharCode(...b);
const count = (s: string, part: string) => s.split(part).length - 1;

test("withCaptureTime agrega la fecha después de JFIF y no toca la imagen", () => {
  const out = withCaptureTime(Uint8Array.from([0xff, 0xd8, ...JFIF, ...REST]), taken);
  assert.deepEqual([...out.subarray(0, 2 + JFIF.length)], [0xff, 0xd8, ...JFIF]);
  assert.equal(out[2 + JFIF.length + 1], 0xe1);
  assert.deepEqual([...out.subarray(-REST.length)], REST);
  assert.equal(count(asText(out), "2027:01:01 14:02:05\0"), 3);
});

test("withCaptureTime reemplaza el Exif del navegador y conserva el perfil de color", () => {
  const icc = seg(0xe2, text("ICC_PROFILE\0abc"));
  const out = asText(withCaptureTime(Uint8Array.from([0xff, 0xd8, ...JFIF, ...seg(0xe1, text("Exif\0\0viejo")), ...icc, ...REST]), taken));
  assert.equal(count(out, "Exif\0\0"), 1);
  assert.ok(!out.includes("viejo"));
  assert.ok(out.includes("ICC_PROFILE\0abc"));
});

test("withCaptureTime funciona sin segmentos APP y deja igual lo que no es JPG", () => {
  const out = withCaptureTime(Uint8Array.from([0xff, 0xd8, ...REST]), taken);
  assert.equal(out[3], 0xe1);
  assert.deepEqual([...out.subarray(-REST.length)], REST);
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
  assert.equal(withCaptureTime(png, taken), png);
});

test("captureTimes separa cada diapositiva un segundo y no mezcla dos exportaciones seguidas", () => {
  const now = Date.UTC(2027, 0, 1, 17, 0, 0);
  const a = captureTimes(6, now).map(Number);
  const b = captureTimes(6, now + 1500).map(Number);
  const all = [...a, ...b];
  assert.equal(a[5], now);
  for (let i = 1; i < all.length; i++) assert.ok(all[i]! - all[i - 1]! >= 1000);
});
