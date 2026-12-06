// Imagen sintética determinista para las pruebas: degradados de luma y tono,
// una franja de piel y otra de grises, con alfa variable. Sin aleatoriedad,
// así las salidas de referencia no cambian entre ejecuciones.
export function syntheticImage(width: number, height: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const u = x / (width - 1), v = y / (height - 1);
      const band = Math.floor(v * 4);
      let r: number, g: number, b: number;
      if (band === 0) { r = g = b = u * 255; }                                   // grises
      else if (band === 1) { r = 225 * u + 20; g = 170 * u + 15; b = 140 * u + 10; } // piel
      else if (band === 2) { r = 255 * u; g = 255 * (1 - u); b = 255 * v; }      // tono
      else { r = 255 * (1 - u); g = 128 * v; b = 255 * u; }
      px[i] = r; px[i + 1] = g; px[i + 2] = b;
      px[i + 3] = 155 + ((x + y) % 101);
    }
  }
  return px;
}

// FNV-1a de 32 bits: huella corta para comparar salidas de referencia.
export function fnv1a(data: Uint8ClampedArray): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
