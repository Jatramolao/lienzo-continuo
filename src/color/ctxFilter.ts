// Detecta usos del filtro nativo del canvas (`ctx.filter = …`), que iOS ignora
// sin avisar. Lo usan la prueba ctxFilter.test.ts y el hook .claude/hooks/iphone.mjs.
// `el.style.filter` (CSS) sí funciona en iPhone y se permite.

const ASSIGNS_FILTER = /(?<!\bstyle)(?:\.filter|\[\s*["'`]filter["'`]\s*\])\s*=(?![=>])/;

// Primero las cadenas, para que un "image/*" no se tome por inicio de comentario.
const STRING_OR_COMMENT = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/.*/g;

/** El mismo código con los comentarios en blanco, para buscar solo en lo que se ejecuta. */
export const withoutComments = (code: string) => code.replace(STRING_OR_COMMENT, (m) => (/^\/[/*]/.test(m) ? m.replace(/[^\n]/g, " ") : m));

/** Devuelve las líneas de código (sin comentarios) que asignan `filter` a un canvas. */
export function findCtxFilter(code: string): string[] {
  return withoutComments(code)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !line.startsWith("*") && ASSIGNS_FILTER.test(line));
}
