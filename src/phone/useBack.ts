// El botón Atrás de Android, y deslizar desde el borde en iPhone, cierran lo último que se abrió en
// vez de salir de la app: salir pierde el trabajo, porque nada se guarda.
import { useEffect, useRef } from "react";

const depthOf = (state: unknown): number => {
  const d = (state as { gafu?: unknown } | null)?.gafu;
  return typeof d === "number" ? d : 0;
};

/** `levels`: qué hacer para cerrar cada cosa abierta, de la más antigua a la más reciente. */
export function useBack(levels: (() => void)[]): void {
  const live = useRef(levels);
  live.current = levels;
  /** En qué paso del historial estamos. */
  const at = useRef(depthOf(history.state));
  /** Hay un `history.go` en camino: hasta que llegue no se toca el historial. */
  const moving = useRef(false);

  const sync = () => {
    if (moving.current) return;
    const want = live.current.length;
    while (at.current < want) history.pushState({ gafu: ++at.current }, "");
    if (at.current > want) {
      moving.current = true;
      history.go(want - at.current);
    }
  };

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const own = moving.current;
      moving.current = false;
      at.current = depthOf(e.state);
      const open = live.current;
      // Adelante no puede reabrir lo que se cerró: `sync` vuelve al paso que corresponde.
      if (own || at.current >= open.length) return sync();
      for (const close of open.slice(at.current).reverse()) close();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(sync, [levels.length]);
}
