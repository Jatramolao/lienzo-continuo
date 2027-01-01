// Lo que en iPhone no funciona o se ve mal y el Chromium de las pruebas no delata: ahí la barra del
// navegador no tapa nada, no queda un `:hover` pegado y esas funciones sí existen. Lo usan la prueba
// iphoneRules.test.ts y el hook .claude/hooks/iphone.mjs. El filtro del canvas va aparte, en ctxFilter.ts.
// Compatibilidad según los datos de MDN (@mdn/browser-compat-data 8.1.14, diciembre de 2026).
import { withoutComments } from "../color/ctxFilter.ts";

interface Rule {
  files: RegExp;
  bad: RegExp;
  why: string;
}

const RULES: Rule[] = [
  {
    files: /^src\/(?!desktop\/).*\.css$/,
    bad: /(?<![\w.])[\d.]+vh\b/,
    why: "en iPhone `vh` cuenta la barra del navegador y lo de abajo queda tapado: usar `dvh`",
  },
  {
    files: /^src\/phone\/.*\.css$/,
    bad: /:hover\b/,
    why: "al tocar, el estado `:hover` queda pegado: usar `:active`",
  },
  {
    files: /\.tsx?$/,
    bad: /\b(?:requestIdleCallback|showSaveFilePicker|showDirectoryPicker|queryLocalFonts)\b|\bnavigator\.vibrate\b/,
    why: "Safari de iPhone no lo tiene",
  },
  {
    files: /\.tsx?$/,
    bad: /\bonScrollEnd(?:Capture)?\b|["']scrollend["']/,
    why: "Safari de iPhone lo tiene recién desde la versión 26.2: usar un temporizador o `onScroll`",
  },
];

/** Problemas de un archivo (ruta desde la raíz del repo), como "línea: motivo". */
export function findIphoneIssues(file: string, code: string): string[] {
  const rules = RULES.filter((r) => r.files.test(file));
  if (!rules.length) return [];
  return withoutComments(code)
    .split("\n")
    .flatMap((line) => rules.filter((r) => r.bad.test(line)).map((r) => `${line.trim()}: ${r.why}`));
}
