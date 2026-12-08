export type PresetId =
  | 'gucci' | 'lindbergh' | 'bourdin' | 'roversi' | 'vogue' | 'dior'
  | 'bleach' | 'split' | 'blade' | 'wong' | 'wes'
  | 'portra' | 'cinestill' | 'hp5' | 'fuji';
// 'libra' (Firma de Autor) se descartó el 2026-10-13, pendiente de reformular:
// ver applyLibra() en processor.ts.

export type GrainLevel = 'none' | 'fine' | 'medium' | 'heavy';

export interface Preset {
  id: PresetId;
  group: 'editorial' | 'cine' | 'film';
  /** Public-facing slug used in export filenames (brand-safe, no external names). */
  slug: string;
  num: string;
  name: string;
  /** Public-facing description. Brand-safe: no people, films or film-stock brands. */
  ref: string;
  swatches: string[];
  defaultIntensity: number;
  defaultGrain: GrainLevel;
}

export const PRESETS: Preset[] = [
  // ── EDITORIAL ─────────────────────────────────────────────────────────
  {
    id: 'gucci', group: 'editorial', slug: 'ambar-calido', num: '01',
    name: 'Ámbar Cálido',
    ref: 'Negros lavados · sombras ámbar · luces doradas',
    swatches: ['#3a2f1f', '#7a5e36', '#b98a4f', '#d9c08a', '#e8dcc0'],
    defaultIntensity: 85, defaultGrain: 'none',
  },
  {
    id: 'lindbergh', group: 'editorial', slug: 'piel-real', num: '02',
    name: 'Piel Real',
    ref: 'Piel sin retoque · color contenido · contraste honesto',
    swatches: ['#1a1714', '#3d3731', '#7a6f65', '#bcb3a8', '#ede8e2'],
    defaultIntensity: 90, defaultGrain: 'fine',
  },
  {
    id: 'bourdin', group: 'editorial', slug: 'graphic-drama', num: '03',
    name: 'Graphic Drama',
    ref: 'Saturación alta · sombras de tinta · el rojo manda',
    swatches: ['#0d0004', '#5c0010', '#c0001a', '#e84060', '#f2b0bb'],
    defaultIntensity: 85, defaultGrain: 'none',
  },
  {
    id: 'roversi', group: 'editorial', slug: 'etereo', num: '04',
    name: 'Etéreo',
    ref: 'Sobreexpuesto · piel rosada · sombras lavanda',
    swatches: ['#2e2028', '#7a5e6e', '#c49ab0', '#e8ccda', '#f8eef4'],
    defaultIntensity: 80, defaultGrain: 'medium',
  },
  {
    id: 'vogue', group: 'editorial', slug: 'editorial-byn', num: '05',
    name: 'Editorial B&N',
    ref: 'Monocromo duro · negros profundos · blancos limpios',
    swatches: ['#000000', '#2b2b2b', '#6e6e6e', '#b8b8b8', '#f4f4f4'],
    defaultIntensity: 100, defaultGrain: 'fine',
  },
  {
    id: 'dior', group: 'editorial', slug: 'couture-fria', num: '06',
    name: 'Couture Fría',
    ref: 'Sombras pizarra · luces de porcelana · color medido',
    swatches: ['#191b21', '#353943', '#6e7580', '#bcc3cc', '#eef1f5'],
    defaultIntensity: 90, defaultGrain: 'none',
  },

  // ── CINEMATOGRÁFICO ───────────────────────────────────────────────────
  {
    id: 'bleach', group: 'cine', slug: 'bleach-plata', num: '07',
    name: 'Bleach · Plata',
    ref: 'Color desangrado · plata en las luces · contraste crudo',
    swatches: ['#1c1f20', '#4a4d4c', '#8a8d88', '#c2c4bd', '#eef0ea'],
    defaultIntensity: 90, defaultGrain: 'none',
  },
  {
    id: 'split', group: 'cine', slug: 'split-cine', num: '08',
    name: 'Split Tone · Cine',
    ref: 'Sombras cian · luces doradas · contraste de cine',
    swatches: ['#1c3338', '#3d6166', '#8a7a4f', '#c2a35e', '#e6d4a0'],
    defaultIntensity: 85, defaultGrain: 'none',
  },
  {
    id: 'blade', group: 'cine', slug: 'niebla-ambar', num: '09',
    name: 'Niebla Ámbar',
    ref: 'Neblina ámbar · cian solo en lo más hondo',
    swatches: ['#0e1a1c', '#1e3c3f', '#7a6040', '#d4a055', '#f0ddb0'],
    defaultIntensity: 88, defaultGrain: 'none',
  },
  {
    id: 'wong', group: 'cine', slug: 'rojo-intimo', num: '10',
    name: 'Rojo Íntimo',
    ref: 'Sombras carmesí · medios de tungsteno · viñeta densa',
    swatches: ['#1a0608', '#5c1010', '#a84428', '#d4804a', '#f0c890'],
    defaultIntensity: 85, defaultGrain: 'none',
  },
  {
    id: 'wes', group: 'cine', slug: 'pastel-brutalista', num: '11',
    name: 'Pastel Brutalista',
    ref: 'Pastel plano · sombras malva · luces rosadas',
    swatches: ['#2a1e28', '#6e4060', '#c490b0', '#e8c8d8', '#f8eef4'],
    defaultIntensity: 82, defaultGrain: 'none',
  },

  // ── FILM STOCK ────────────────────────────────────────────────────────
  {
    id: 'portra', group: 'film', slug: 'negativo-calido', num: '12',
    name: 'Negativo Cálido 400',
    ref: 'Negativo cálido · piel suave · curva amable',
    swatches: ['#1a120a', '#4a3420', '#9a7050', '#d4aa80', '#f0e0c8'],
    defaultIntensity: 88, defaultGrain: 'fine',
  },
  {
    id: 'cinestill', group: 'film', slug: 'tungsteno-800', num: '13',
    name: 'Tungsteno 800',
    ref: 'Luz artificial · naranja quemado · sombras de tinta',
    swatches: ['#1a0a00', '#5a2810', '#b06030', '#e09050', '#f8d0a0'],
    defaultIntensity: 85, defaultGrain: 'medium',
  },
  {
    id: 'hp5', group: 'film', slug: 'monocromo-clasico', num: '14',
    name: 'Monocromo Clásico',
    ref: 'Grises suaves · sepia apenas · grano de laboratorio',
    swatches: ['#0d0b09', '#2e2820', '#6a6058', '#b0a898', '#ede8e2'],
    defaultIntensity: 95, defaultGrain: 'medium',
  },
  {
    id: 'fuji', group: 'film', slug: 'negativo-frio', num: '15',
    name: 'Negativo Frío 160',
    ref: 'Cian en sombras · pastel frío · aire liviano',
    swatches: ['#0a1014', '#243040', '#506878', '#90b0b8', '#d8eaee'],
    defaultIntensity: 85, defaultGrain: 'fine',
  },
];
