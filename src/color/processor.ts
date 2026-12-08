import type { PresetId, GrainLevel } from './presets.ts';


export const GRAIN_LEVELS: Record<GrainLevel, number> = { none: 0, fine: 5, medium: 12, heavy: 22 };

const clamp = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

// Piecewise linear curve LUT for Vogue B&W S-curve
// Points: heavily crushed shadows, boosted highlights
function buildSCurveLUT(): Uint8Array {
  const pts: [number, number][] = [[0, 0], [55, 22], [128, 138], [200, 232], [255, 255]];
  const lut = new Uint8Array(256);
  for (let x = 0; x <= 255; x++) {
    let y = 255;
    for (let i = 0; i < pts.length - 1; i++) {
      if (x <= pts[i + 1][0]) {
        const t = (x - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
        y = pts[i][1] + t * (pts[i + 1][1] - pts[i][1]);
        break;
      }
    }
    lut[x] = clamp(y);
  }
  return lut;
}

const S_CURVE = buildSCurveLUT();

// ---------- Effect: Gucci Film Cálido ----------
function applyGucci(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const cx = width * 0.5, cy = height * 0.5;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  const VIG = 0.42;
  const LIFT = 18;
  const LIFT_SCALE = (255 - LIFT) / 255;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];

    // Original luma (for split toning weights)
    const luma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. Lift blacks — creates the signature matte/faded look
    let r = LIFT + sr * LIFT_SCALE;
    let g = LIFT + sg * LIFT_SCALE;
    let b = LIFT + sb * LIFT_SCALE;

    // 2. Saturation boost +28 %
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * 1.28;
    g = gray + (g - gray) * 1.28;
    b = gray + (b - gray) * 1.28;

    // 3. Warm split tone — shadows amber, highlights gold
    if (luma < 90) {
      const w = (90 - luma) / 90;
      r += 14 * w;
      g += 4 * w;
      b -= 10 * w;
    }
    if (luma > 165) {
      const w = (luma - 165) / 90;
      r += 9 * w;
      g += 6 * w;
      b -= 6 * w;
    }

    // 4. Vignette
    const px = (i >> 2) % width - cx;
    const py = ((i >> 2) / width) | 0;
    const dist = Math.sqrt(px * px + (py - cy) * (py - cy)) / maxDist;
    const vig = 1 - VIG * dist * dist;
    r *= vig; g *= vig; b *= vig;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Vogue B&N Contraste ----------
function applyVogue(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const cx = width * 0.5, cy = height * 0.5;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  const VIG = 0.58;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];

    // 1. Luma-weighted grayscale (Rec. 601)
    const gray = S_CURVE[(0.299 * sr + 0.587 * sg + 0.114 * sb) | 0];

    // 2. Vignette
    const px = (i >> 2) % width - cx;
    const py = ((i >> 2) / width) | 0;
    const dist = Math.sqrt(px * px + (py - cy) * (py - cy)) / maxDist;
    const vig = 1 - VIG * dist * dist;
    const val = clamp(gray * vig);

    dst[i] = val; dst[i + 1] = val; dst[i + 2] = val; dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Bleach Bypass Plata ----------
function applyBleach(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  _width: number,
  _height: number
): void {
  const DESAT = 0.38; // retain 38 % saturation
  const CONTRAST = 1.34;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];

    // 1. Desaturate (62 % desaturation)
    const gray = 0.299 * sr + 0.587 * sg + 0.114 * sb;
    let r = gray + (sr - gray) * DESAT;
    let g = gray + (sg - gray) * DESAT;
    let b = gray + (sb - gray) * DESAT;

    // 2. High contrast
    r = (r - 128) * CONTRAST + 128;
    g = (g - 128) * CONTRAST + 128;
    b = (b - 128) * CONTRAST + 128;

    // Recalculate luma after contrast
    const luma2 = 0.299 * r + 0.587 * g + 0.114 * b;

    // 3. Metallic sheen — warm bright whites
    if (luma2 > 195) {
      const w = (luma2 - 195) / 60;
      r += 8 * w; g += 9 * w; b += 6 * w;
    }

    // 4. Cool/green cast in deep shadows
    if (luma2 < 75) {
      const w = (75 - luma2) / 75;
      r -= 5 * w; g += 6 * w; b += 10 * w;
    }

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Split Tone Cine ----------
function applySplitTone(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const cx = width * 0.5, cy = height * 0.5;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  const VIG = 0.42;
  const CONTRAST = 1.14;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];

    // Original luma for split weights
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. Contrast
    let r = (sr - 128) * CONTRAST + 128;
    let g = (sg - 128) * CONTRAST + 128;
    let b = (sb - 128) * CONTRAST + 128;

    // 2. Teal shadows — sombras hacia cian/azul
    if (origLuma < 85) {
      const w = (85 - origLuma) / 85;
      r -= 10 * w;
      g += 6 * w;
      b += 28 * w;
    }

    // 3. Gold highlights — altas luces hacia rojo/amarillo
    if (origLuma > 155) {
      const w = (origLuma - 155) / 100;
      r += 24 * w;
      g += 12 * w;
      b -= 8 * w;
    }

    // 4. Vignette
    const px = (i >> 2) % width - cx;
    const py = ((i >> 2) / width) | 0;
    const dist = Math.sqrt(px * px + (py - cy) * (py - cy)) / maxDist;
    const vig = 1 - VIG * dist * dist;
    r *= vig; g *= vig; b *= vig;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Dior · Couture Fría ----------
function applyDior(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const cx = width * 0.5, cy = height * 0.5;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  const VIG = 0.22;
  const LIFT = 10;
  const LIFT_SCALE = (255 - LIFT) / 255;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. Slight lift — clean, elevated blacks (not crushed)
    let r = LIFT + sr * LIFT_SCALE;
    let g = LIFT + sg * LIFT_SCALE;
    let b = LIFT + sb * LIFT_SCALE;

    // 2. Refined desaturation −12 % — subdued, precise
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * 0.88;
    g = gray + (g - gray) * 0.88;
    b = gray + (b - gray) * 0.88;

    // 3. Gentle contrast — precision without drama
    r = (r - 128) * 1.08 + 128;
    g = (g - 128) * 1.08 + 128;
    b = (b - 128) * 1.08 + 128;

    // 4. Dior cool grade — blue-slate shadows, porcelain highlights
    if (origLuma < 88) {
      // Shadows: signature Dior blue-slate cast
      const w = (88 - origLuma) / 88;
      r -= 10 * w; g -= 1 * w; b += 20 * w;
    }
    if (origLuma >= 88 && origLuma < 162) {
      // Midtones: very subtle cool (barely perceptible, adds refinement)
      const w = 1 - Math.abs(origLuma - 125) / 74;
      r -= 2 * w; b += 6 * w;
    }
    if (origLuma > 172) {
      // Highlights: cool porcelain whites (Dior's trademark clean light)
      const w = (origLuma - 172) / 83;
      r += 1 * w; g += 3 * w; b += 12 * w;
    }

    // 5. Very subtle vignette — Dior doesn't do heavy corners
    const px = (i >> 2) % width - cx;
    const py = ((i >> 2) / width | 0) - cy;
    const dist = Math.sqrt(px * px + py * py) / maxDist;
    const vig = 1 - VIG * dist * dist;
    r *= vig; g *= vig; b *= vig;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Piel Real (Peter Lindbergh) ----------
function applyLindbergh(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  _width: number,
  _height: number
): void {
  const DESAT = 0.80; // retain 80% saturation — subdued but not monochrome
  const LIFT = 5;
  const LIFT_SCALE = (255 - LIFT) / 255;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];

    // 1. Slight lift — no crushed blacks, skin-first approach
    let r = LIFT + sr * LIFT_SCALE;
    let g = LIFT + sg * LIFT_SCALE;
    let b = LIFT + sb * LIFT_SCALE;

    // 2. Gentle desaturation — real skin, not instagram skin
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * DESAT;
    g = gray + (g - gray) * DESAT;
    b = gray + (b - gray) * DESAT;

    // 3. Lindbergh's warmth in midtones — barely perceptible, adds life
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    if (luma >= 80 && luma <= 175) {
      const w = 1 - Math.abs(luma - 128) / 80;
      r += 5 * w; g += 2 * w; b -= 4 * w;
    }

    // 4. Very slight contrast pull — authentic, not punchy
    r = (r - 128) * 1.06 + 128;
    g = (g - 128) * 1.06 + 128;
    b = (b - 128) * 1.06 + 128;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Graphic Drama (Guy Bourdin) ----------
function applyBourdin(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const cx = width * 0.5, cy = height * 0.5;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  const VIG = 0.60;
  const CONTRAST = 1.35;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. High contrast — graphic, no apologies
    let r = (sr - 128) * CONTRAST + 128;
    let g = (sg - 128) * CONTRAST + 128;
    let b = (sb - 128) * CONTRAST + 128;

    // 2. Saturation boost +45%
    const gray2 = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray2 + (r - gray2) * 1.45;
    g = gray2 + (g - gray2) * 1.45;
    b = gray2 + (b - gray2) * 1.45;

    // 3. Deep warm shadows — Bourdin's signature inky-red darks
    if (origLuma < 80) {
      const w = (80 - origLuma) / 80;
      r += 12 * w; g -= 6 * w; b -= 10 * w;
    }

    // 4. Vivid highlight push — reds and magentas sing
    if (origLuma > 175) {
      const w = (origLuma - 175) / 80;
      r += 14 * w; g -= 4 * w; b += 5 * w;
    }

    // 5. Heavy vignette — Bourdin's claustrophobic framing
    const px = (i >> 2) % width - cx;
    const py = ((i >> 2) / width | 0) - cy;
    const dist = Math.sqrt(px * px + py * py) / maxDist;
    const vig = 1 - VIG * dist * dist;
    r *= vig; g *= vig; b *= vig;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Etéreo (Paolo Roversi) ----------
function applyRoversi(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const cx = width * 0.5, cy = height * 0.5;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  const VIG = 0.18;
  const LIFT = 28;
  const LIFT_SCALE = (255 - LIFT) / 255;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. Heavy lift — the Roversi overexposed base
    let r = LIFT + sr * LIFT_SCALE;
    let g = LIFT + sg * LIFT_SCALE;
    let b = LIFT + sb * LIFT_SCALE;

    // 2. Low contrast — dreamy compression
    r = (r - 128) * 0.84 + 128;
    g = (g - 128) * 0.84 + 128;
    b = (b - 128) * 0.84 + 128;

    // 3. Global rose warmth — Roversi's photographic skin
    r += 8; g += 2; b += 6;

    // 4. Lavender shadows — violet-cool darkness
    if (origLuma < 95) {
      const w = (95 - origLuma) / 95;
      r += 6 * w; g += 2 * w; b += 18 * w;
    }

    // 5. Pink-white highlights — ethereal blown-out luminosity
    if (origLuma > 170) {
      const w = (origLuma - 170) / 85;
      r += 16 * w; g += 8 * w; b += 12 * w;
    }

    // 6. Soft vignette — barely there
    const px = (i >> 2) % width - cx;
    const py = ((i >> 2) / width | 0) - cy;
    const dist = Math.sqrt(px * px + py * py) / maxDist;
    const vig = 1 - VIG * dist * dist;
    r *= vig; g *= vig; b *= vig;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Niebla Ámbar (Blade Runner 2049) ----------
function applyBlade(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const cx = width * 0.5, cy = height * 0.5;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  const VIG = 0.32;
  const DESAT = 0.72; // desaturate base — Deakins' muted palette
  const LIFT = 18;
  const LIFT_SCALE = (255 - LIFT) / 255;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. Lift + slight desaturation — the amber fog base
    let r = LIFT + sr * LIFT_SCALE;
    let g = LIFT + sg * LIFT_SCALE;
    let b = LIFT + sb * LIFT_SCALE;

    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * DESAT;
    g = gray + (g - gray) * DESAT;
    b = gray + (b - gray) * DESAT;

    // 2. Low contrast — cinematic compression
    r = (r - 128) * 0.92 + 128;
    g = (g - 128) * 0.92 + 128;
    b = (b - 128) * 0.92 + 128;

    // 3. Teal only in very deep shadows — restrained, not clichéd
    if (origLuma < 60) {
      const w = (60 - origLuma) / 60;
      r -= 8 * w; g += 8 * w; b += 16 * w;
    }

    // 4. Amber dominates from midtones upward — the Blade Runner signature
    if (origLuma >= 75 && origLuma <= 200) {
      const w = 1 - Math.abs(origLuma - 138) / 90;
      r += 24 * w; g += 10 * w; b -= 28 * w;
    }
    if (origLuma > 200) {
      const w = (origLuma - 200) / 55;
      r += 12 * w; g += 7 * w; b -= 18 * w;
    }

    // 5. Vignette
    const px = (i >> 2) % width - cx;
    const py = ((i >> 2) / width | 0) - cy;
    const dist = Math.sqrt(px * px + py * py) / maxDist;
    const vig = 1 - VIG * dist * dist;
    r *= vig; g *= vig; b *= vig;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Rojo Íntimo (Wong Kar-wai) ----------
function applyWong(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const cx = width * 0.5, cy = height * 0.5;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  const VIG = 0.48;
  const CONTRAST = 1.18;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. Contrast — Wong's scenes have presence
    let r = (sr - 128) * CONTRAST + 128;
    let g = (sg - 128) * CONTRAST + 128;
    let b = (sb - 128) * CONTRAST + 128;

    // 2. Saturation +28% — warm tones amplified
    const gray2 = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray2 + (r - gray2) * 1.28;
    g = gray2 + (g - gray2) * 1.28;
    b = gray2 + (b - gray2) * 1.28;

    // 3. Warm crimson shadows — intimate, incandescent
    if (origLuma < 90) {
      const w = (90 - origLuma) / 90;
      r += 22 * w; g += 2 * w; b -= 12 * w;
    }

    // 4. Gold midtones — tungsten-lit interiors
    if (origLuma >= 90 && origLuma <= 168) {
      const w = 1 - Math.abs(origLuma - 129) / 78;
      r += 16 * w; g += 5 * w; b -= 14 * w;
    }

    // 5. Warm highlights — no cold whites in Wong's world
    if (origLuma > 168) {
      const w = (origLuma - 168) / 87;
      r += 14 * w; g += 10 * w; b -= 18 * w;
    }

    // 6. Dense vignette — Wong's claustrophobic beauty
    const px = (i >> 2) % width - cx;
    const py = ((i >> 2) / width | 0) - cy;
    const dist = Math.sqrt(px * px + py * py) / maxDist;
    const vig = 1 - VIG * dist * dist;
    r *= vig; g *= vig; b *= vig;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Pastel Brutalista (Wes Anderson) ----------
function applyWes(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const cx = width * 0.5, cy = height * 0.5;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  const VIG = 0.15;
  const LIFT = 24;
  const LIFT_SCALE = (255 - LIFT) / 255;
  const DESAT = 0.85; // -15% saturation for pastel quality

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. Lift — no true blacks in Wes Anderson's world
    let r = LIFT + sr * LIFT_SCALE;
    let g = LIFT + sg * LIFT_SCALE;
    let b = LIFT + sb * LIFT_SCALE;

    // 2. Gentle desaturation — pastel quality
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * DESAT;
    g = gray + (g - gray) * DESAT;
    b = gray + (b - gray) * DESAT;

    // 3. Low contrast — flat, graphic, storybook
    r = (r - 128) * 0.88 + 128;
    g = (g - 128) * 0.88 + 128;
    b = (b - 128) * 0.88 + 128;

    // 4. Lavender-mauve shadows — the Grand Budapest palette
    if (origLuma < 92) {
      const w = (92 - origLuma) / 92;
      r += 8 * w; g += 3 * w; b += 22 * w;
    }

    // 5. Rose-pink highlights — the Wes Anderson glow
    if (origLuma > 168) {
      const w = (origLuma - 168) / 87;
      r += 20 * w; g += 9 * w; b += 14 * w;
    }

    // 6. Global tint — very subtle rose cast throughout
    r += 4; b += 5;

    // 7. Barely-there vignette — Wes keeps things legible
    const px = (i >> 2) % width - cx;
    const py = ((i >> 2) / width | 0) - cy;
    const dist = Math.sqrt(px * px + py * py) / maxDist;
    const vig = 1 - VIG * dist * dist;
    r *= vig; g *= vig; b *= vig;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Negativo Cálido 400 (Portra) ----------
function applyPortra(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  _width: number,
  _height: number
): void {
  // 1D LUT tone curves per channel — emulates Portra's characteristic response
  const rLUT = new Uint8Array(256);
  const gLUT = new Uint8Array(256);
  const bLUT = new Uint8Array(256);
  for (let x = 0; x <= 255; x++) {
    // R: warm boost in midtones, gentle roll-off in highlights
    const rt = x / 255;
    rLUT[x] = clamp(255 * (rt < 0.5
      ? 0.5 * Math.pow(2 * rt, 0.88)
      : 1 - 0.5 * Math.pow(2 * (1 - rt), 0.94)) + 6 * rt);
    // G: nearly neutral with gentle lift in shadows
    gLUT[x] = clamp(x + (x < 80 ? 3 * (1 - x / 80) : 0) + (x > 180 ? 2 * (x - 180) / 75 : 0));
    // B: pulled back slightly — creates Portra's warm color cast
    bLUT[x] = clamp(x * 0.91 - 4 * (1 - x / 255));
  }

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    let r = rLUT[sr], g = gLUT[sg], b = bLUT[sb];

    // Portra's signature: warm skin push in midrange
    if (origLuma >= 95 && origLuma <= 195) {
      const w = 1 - Math.abs(origLuma - 145) / 85;
      r += 8 * w; g += 2 * w; b -= 6 * w;
    }

    // Portra's soft shadow — lifted blacks with slight warmth
    if (origLuma < 55) {
      const w = (55 - origLuma) / 55;
      r += 4 * w; g += 2 * w;
    }

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Tungsteno 800 (CineStill) ----------
function applyCinestill(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  _width: number,
  _height: number
): void {
  const LIFT = 12;
  const LIFT_SCALE = (255 - LIFT) / 255;
  const DESAT = 0.78;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. Lift + base desaturation — CineStill's "exposed in tungsten" base
    let r = LIFT + sr * LIFT_SCALE;
    let g = LIFT + sg * LIFT_SCALE;
    let b = LIFT + sb * LIFT_SCALE;

    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * DESAT;
    g = gray + (g - gray) * DESAT;
    b = gray + (b - gray) * DESAT;

    // 2. Strong tungsten orange cast — the CineStill signature
    r += 28; g += 8; b -= 32;

    // 3. Deep inky shadows with warm-red bias
    if (origLuma < 70) {
      const w = (70 - origLuma) / 70;
      r += 14 * w; g -= 4 * w; b -= 14 * w;
    }

    // 4. Burnt-orange/amber highlights — street lamp glow
    if (origLuma > 160) {
      const w = (origLuma - 160) / 95;
      r += 18 * w; g += 6 * w; b -= 24 * w;
    }

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Monocromo Clásico (HP5) ----------
function applyHP5(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  _width: number,
  _height: number
): void {
  // HP5: classic panchromatic response — slightly orange-filtered (boosts R)
  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];

    // Panchromatic weighted luma (HP5 is slightly warm-sensitive)
    const luma = (0.35 * sr + 0.54 * sg + 0.11 * sb) | 0;

    // HP5 characteristic curve: slight lift in shadows, long gradation
    let v: number;
    if (luma < 30) {
      v = luma * 0.65 + 5;                // lifted foot
    } else if (luma < 200) {
      v = 20 + (luma - 30) * 1.05;        // long straight section
    } else {
      v = 20 + 170 * 1.05 + (luma - 200) * 0.80; // gentle shoulder
    }

    // Very subtle sepia warmth — old paper base
    const sepia = clamp(v);
    const sepiaR = clamp(v * 1.04);
    const sepiaB = clamp(v * 0.94);

    dst[i] = sepiaR; dst[i + 1] = sepia; dst[i + 2] = sepiaB; dst[i + 3] = src[i + 3];
  }
}

// ---------- Effect: Negativo Frío 160 (Fuji 400H) ----------
function applyFuji(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  _width: number,
  _height: number
): void {
  const DESAT = 0.82;
  const LIFT = 8;
  const LIFT_SCALE = (255 - LIFT) / 255;

  for (let i = 0; i < src.length; i += 4) {
    const sr = src[i], sg = src[i + 1], sb = src[i + 2];
    const origLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    // 1. Slight lift + partial desaturation — Fuji's clean pastel base
    let r = LIFT + sr * LIFT_SCALE;
    let g = LIFT + sg * LIFT_SCALE;
    let b = LIFT + sb * LIFT_SCALE;

    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * DESAT;
    g = gray + (g - gray) * DESAT;
    b = gray + (b - gray) * DESAT;

    // 2. Fuji's signature: cyan/green shadows, cooler overall
    r -= 4; g += 3; b += 8;

    // 3. Cool cyan in midtones — Fuji's aquatic quality
    if (origLuma >= 70 && origLuma <= 185) {
      const w = 1 - Math.abs(origLuma - 128) / 85;
      r -= 6 * w; g += 5 * w; b += 12 * w;
    }

    // 4. Cool pastel highlights — no warm whites
    if (origLuma > 185) {
      const w = (origLuma - 185) / 70;
      r -= 2 * w; g += 3 * w; b += 8 * w;
    }

    // 5. Low contrast — Fuji's airy feel
    r = (r - 128) * 0.94 + 128;
    g = (g - 128) * 0.94 + 128;
    b = (b - 128) * 0.94 + 128;

    dst[i] = clamp(r); dst[i + 1] = clamp(g); dst[i + 2] = clamp(b); dst[i + 3] = src[i + 3];
  }
}

// ---------- Public API ----------

export function applyPreset(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  presetId: PresetId,
  width: number,
  height: number
): void {
  switch (presetId) {
    case 'gucci':      applyGucci(src, dst, width, height);      break;
    case 'lindbergh':  applyLindbergh(src, dst, width, height);  break;
    case 'bourdin':    applyBourdin(src, dst, width, height);     break;
    case 'roversi':    applyRoversi(src, dst, width, height);     break;
    case 'vogue':      applyVogue(src, dst, width, height);       break;
    case 'dior':       applyDior(src, dst, width, height);        break;
    case 'bleach':     applyBleach(src, dst, width, height);      break;
    case 'split':      applySplitTone(src, dst, width, height);   break;
    case 'blade':      applyBlade(src, dst, width, height);       break;
    case 'wong':       applyWong(src, dst, width, height);        break;
    case 'wes':        applyWes(src, dst, width, height);         break;
    case 'portra':     applyPortra(src, dst, width, height);      break;
    case 'cinestill':  applyCinestill(src, dst, width, height);   break;
    case 'hp5':        applyHP5(src, dst, width, height);         break;
    case 'fuji':       applyFuji(src, dst, width, height);        break;
  }
}

export function blendPixels(
  original: Uint8ClampedArray,
  processed: Uint8ClampedArray,
  intensity: number
): Uint8ClampedArray {
  const result = new Uint8ClampedArray(original.length);
  const t = intensity / 100;
  const s = 1 - t;
  for (let i = 0; i < original.length; i++) {
    if ((i & 3) === 3) { result[i] = original[i]; continue; }
    result[i] = clamp(original[i] * s + processed[i] * t);
  }
  return result;
}
