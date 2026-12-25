// Detecta usos del filtro nativo del canvas (`ctx.filter = …`), que iOS ignora
// sin avisar. Lo usan la prueba ctxFilter.test.ts y el hook .claude/hooks/ctx-filter.mjs.
// `el.style.filter` (CSS) sí funciona en iPhone y se permite.

const ASSIGNS_FILTER = /(?<!\bstyle)(?:\.filter|\[\s*["'`]filter["'`]\s*\])\s*=(?![=>])/;

/** Devuelve las líneas de código (sin comentarios) que asignan `filter` a un canvas. */
export function findCtxFilter(code: string): string[] {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "").trim())
    .filter((line) => !line.startsWith("*") && ASSIGNS_FILTER.test(line));
}
