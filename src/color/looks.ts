// src/looks.ts — Looks de un toque.
//
// Un Look es una receta curada que fija TODO el estado de una vez: preset de
// color, intensidad, grano y efectos ópticos. Es la capa que ve el público; los
// 15 presets quedan como "Ajuste fino" para quien quiere afinar a mano.
//
// Los Looks no tienen pixel-math propia: solo combinan presets existentes con
// cantidades distintas. Cambiar una receta aquí no toca processor.ts.
//
// Sin Look Libra: la firma `libra` se descartó el 2026-10-13 y se formulará de
// nuevo (decisión de Juan). Cuando vuelva, entra aquí como un Look más.
//
// Orden: lo que más le sirve a alguien que nunca editó. Primero lo que favorece
// a casi cualquier foto (retrato natural), después los looks con más carácter.

import type { PresetId, GrainLevel } from './presets.ts';

export type LookId =
  | 'piel-real' | 'pasarela-noche' | 'backstage' | 'negro-editorial'
  | 'etereo' | 'sala-ambar' | 'plata-cruda';

export interface Look {
  id: LookId;
  /** Nombre público (tarjeta). */
  name: string;
  /** Una línea de tono de marca: qué hace el Look, no a quién imita. */
  desc: string;
  preset: PresetId;
  intensity: number;      // 0–100
  grain: GrainLevel;
  orton: number;          // 0–100
  halation: number;       // 0–100
  tiltShift: number;      // 0–100 (foco y banda vuelven a sus valores por defecto)
}

export const LOOKS: Look[] = [
  {
    id: 'piel-real', name: 'Piel Real',
    desc: 'Retrato sin retoque: la piel como es, con un brillo apenas.',
    preset: 'lindbergh', intensity: 90, grain: 'fine', orton: 12, halation: 0, tiltShift: 0,
  },
  {
    id: 'pasarela-noche', name: 'Pasarela Noche',
    desc: 'Flash duro, rojos al frente y luces que sangran.',
    preset: 'bourdin', intensity: 85, grain: 'medium', orton: 0, halation: 30, tiltShift: 0,
  },
  {
    id: 'backstage', name: 'Backstage',
    desc: 'Luz de camarín, naranja quemado, grano vivo.',
    preset: 'cinestill', intensity: 80, grain: 'medium', orton: 0, halation: 20, tiltShift: 0,
  },
  {
    id: 'negro-editorial', name: 'Negro Editorial',
    desc: 'Monocromo duro, listo para portada.',
    preset: 'vogue', intensity: 100, grain: 'fine', orton: 0, halation: 0, tiltShift: 0,
  },
  {
    id: 'etereo', name: 'Etéreo',
    desc: 'Sobreexpuesto y suave: luz que envuelve el rostro.',
    preset: 'roversi', intensity: 75, grain: 'fine', orton: 30, halation: 0, tiltShift: 0,
  },
  {
    id: 'sala-ambar', name: 'Sala Ámbar',
    desc: 'Humo de pasarela y ámbar en el aire.',
    preset: 'blade', intensity: 85, grain: 'fine', orton: 0, halation: 25, tiltShift: 0,
  },
  {
    id: 'plata-cruda', name: 'Plata Cruda',
    desc: 'Color desangrado y contraste crudo, sin concesiones.',
    preset: 'bleach', intensity: 85, grain: 'medium', orton: 0, halation: 0, tiltShift: 0,
  },
];

/** Look de la primera visita: el primero de la tira, el que favorece a más fotos. */
export const DEFAULT_LOOK: LookId = 'piel-real';

/** Look del antes/después de la portada: uno con contraste visible a primera vista. */
export const HERO_LOOK: LookId = 'pasarela-noche';
