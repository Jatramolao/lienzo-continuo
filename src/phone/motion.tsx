// Animaciones del teléfono hechas solo con CSS (sin librerías): número que gira y deslizador tipo dial.
// Se apagan con "reducir movimiento" del sistema (regla global en styles.css).
import { useRef } from "react";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** Número entero de -999 a 999 cuyas cifras giran como un odómetro al cambiar. */
export function RollingNumber({ value, className }: { value: number; className?: string }) {
  const v = Math.min(999, Math.abs(Math.round(value)));
  const cols = [Math.floor(v / 100), Math.floor(v / 10) % 10, v % 10];
  const shown = [v >= 100, v >= 10, true];
  return (
    <span className={`ph-roll${className ? ` ${className}` : ""}`} aria-hidden="true">
      {value < 0 && "−"}
      {cols.map((d, i) => (
        <span key={i} className="ph-roll-col" data-on={shown[i] ? "" : undefined}>
          <span className="ph-roll-strip" style={{ transform: `translateY(${-d * 10}%)` }}>
            {DIGITS.map((n) => (
              <span key={n}>{n}</span>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}

const TICKS = Array.from({ length: 51 }, (_, i) => i / 50);

/**
 * Deslizador con marcas: se iluminan en ámbar desde `from` hasta el valor. Encima va un input range
 * nativo, que es el que se arrastra y el que lee un lector de pantalla.
 */
export function DialSlider({
  value,
  label,
  onChange,
  min = 0,
  max = 100,
  from = min,
  valueText,
}: {
  value: number;
  label: string;
  /** `byKeys`: el cambio vino del teclado, que avanza de a uno. */
  onChange: (v: number, byKeys: boolean) => void;
  min?: number;
  max?: number;
  from?: number;
  valueText?: string;
}) {
  const byKeys = useRef(false);
  const at = (v: number) => (v - min) / (max - min);
  const [lo, hi] = [at(Math.min(value, from)), at(Math.max(value, from))];
  return (
    <div className="ph-dial">
      <div className="ph-dial-ticks" aria-hidden="true">
        {TICKS.map((t, i) => (
          <span key={t} className="ph-dial-tick" data-major={i % 5 === 0 ? "" : undefined} data-lit={t >= lo - 1e-9 && t <= hi + 1e-9 ? "" : undefined} />
        ))}
      </div>
      <input
        className="ph-dial-input"
        type="range"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        aria-valuetext={valueText}
        onKeyDown={() => (byKeys.current = true)}
        onPointerDown={() => (byKeys.current = false)}
        onChange={(e) => onChange(Number(e.target.value), byKeys.current)}
      />
    </div>
  );
}
