// Animaciones del teléfono hechas solo con CSS (sin librerías): número que gira y deslizador tipo dial.
// Se apagan con "reducir movimiento" del sistema (regla global en styles.css).

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** Número entero 0–999 cuyas cifras giran como un odómetro al cambiar. */
export function RollingNumber({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(999, Math.round(value)));
  const cols = [Math.floor(v / 100), Math.floor(v / 10) % 10, v % 10];
  const shown = [v >= 100, v >= 10, true];
  return (
    <span className={`ph-roll${className ? ` ${className}` : ""}`} aria-hidden="true">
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

const TICKS = Array.from({ length: 51 }, (_, i) => i * 2);

/** Deslizador 0–100 con marcas: se iluminan en ámbar hasta el valor. Es un input range nativo encima. */
export function DialSlider({
  value,
  label,
  onChange,
}: {
  value: number;
  label: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="ph-dial">
      <div className="ph-dial-ticks" aria-hidden="true">
        {TICKS.map((t) => (
          <span key={t} className="ph-dial-tick" data-major={t % 10 === 0 ? "" : undefined} data-lit={t <= value ? "" : undefined} />
        ))}
      </div>
      <input
        className="ph-dial-input"
        type="range"
        min={0}
        max={100}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}
