// Piezas que comparten los dos pasos del teléfono: barra superior, panel, pestañas y avisos.
import { useRef, useState, type ReactNode } from "react";
import { useMedia } from "../ui.tsx";
import { IconClose } from "./icons.tsx";

export function TopBar({ left, title, sub, action }: { left?: ReactNode; title: string; sub: string; action: ReactNode }) {
  return (
    <header className="ph-top">
      <div className="ph-top-side">{left}</div>
      <div className="ph-title">
        <h1 className="ph-title-main">{title}</h1>
        <span className="ph-title-sub">{sub}</span>
      </div>
      <div className="ph-top-side ph-top-end">{action}</div>
    </header>
  );
}

export interface Tab<T extends string> {
  id: T;
  name: string;
  icon: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}

export function TabBar<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: Tab<T>[]; value: T | null; onChange: (id: T) => void }) {
  const active = value === null ? -1 : tabs.findIndex((t) => t.id === value);
  return (
    <nav className="ph-tabs" aria-label={label}>
      {active >= 0 && (
        <span
          className="ph-tabs-mark"
          aria-hidden="true"
          style={{ width: `calc((100% - 8px) / ${tabs.length})`, transform: `translateX(${active * 100}%)` }}
        />
      )}
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`ph-tab${t.danger ? " is-danger" : ""}`}
          aria-current={value === t.id ? "page" : undefined}
          disabled={t.disabled}
          onClick={() => onChange(t.id)}
        >
          {t.icon}
          <span>{t.name}</span>
        </button>
      ))}
    </nav>
  );
}

/** ¿Está desplegado el panel? Con el teléfono girado va al costado: plegarlo no daría espacio y siempre se ve. */
export function usePanelOpen(): [open: boolean, setOpen: (open: boolean) => void] {
  const [open, setOpen] = useState(true);
  const beside = useMedia("(orientation: landscape)");
  return [open || beside, (next) => setOpen(next || beside)];
}

/** Cuánto hay que arrastrar el tirador para plegar o desplegar el panel. */
const PULL = 18;

/**
 * Panel sobre las pestañas. Mide siempre lo mismo, para que la foto no salte al cambiar de pestaña,
 * y se pliega (tocando o arrastrando el tirador) para verla en grande.
 */
export function Panel({
  open,
  onOpen,
  tall = false,
  children,
}: {
  open: boolean;
  /** Sin esto el panel no se puede plegar. */
  onOpen?: (open: boolean) => void;
  tall?: boolean;
  children: ReactNode;
}) {
  const drag = useRef<{ y: number; used: boolean } | null>(null);
  return (
    <section className={`ph-panel${open ? "" : " is-closed"}${tall ? " is-tall" : ""}`}>
      {onOpen && (
        <button
          type="button"
          className="ph-grip"
          aria-expanded={open}
          aria-label={open ? "Ocultar las herramientas" : "Mostrar las herramientas"}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { y: e.clientY, used: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.used) return;
            const dy = e.clientY - d.y;
            if (Math.abs(dy) < PULL) return;
            d.used = true;
            onOpen(dy < 0);
          }}
          onClick={() => {
            // Tras arrastrar también llega un clic: no debe deshacer el gesto.
            if (!drag.current?.used) onOpen(!open);
            drag.current = null;
          }}
        />
      )}
      {open && children}
    </section>
  );
}

/** Aviso sobre la foto o el lienzo, con una acción opcional. */
export function Toast({ text, action, onDismiss }: { text: string; action?: { label: string; onClick: () => void }; onDismiss?: () => void }) {
  return (
    <div className="ph-toast">
      <span role="status">{text}</span>
      {action && (
        <button type="button" className="ph-toast-action" onClick={action.onClick}>
          {action.label}
        </button>
      )}
      {onDismiss && !action && (
        <button type="button" className="ph-toast-close" aria-label="Cerrar el aviso" onClick={onDismiss}>
          <IconClose />
        </button>
      )}
    </div>
  );
}

export interface Notice {
  text: string;
  action?: { label: string; onClick: () => void };
  onDismiss?: () => void;
}
