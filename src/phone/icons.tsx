// Íconos de trazo para las barras del teléfono. Decorativos: el texto de cada botón los nombra.
import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="ph-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const IconLooks = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="8" r="2" />
    <circle cx="8.5" cy="14" r="2" />
    <circle cx="15.5" cy="14" r="2" />
  </Icon>
);
export const IconAdjust = () => (
  <Icon>
    <path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="12" r="2" />
    <circle cx="18" cy="17" r="2" />
  </Icon>
);
export const IconPhotos = () => (
  <Icon>
    <rect x="3.5" y="4.5" width="17" height="15" />
    <circle cx="9" cy="10" r="1.8" />
    <path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5" />
  </Icon>
);
export const IconTemplate = () => (
  <Icon>
    <rect x="3" y="6" width="18" height="12" />
    <path d="M9 6v12M15 6v12" />
  </Icon>
);
export const IconFormat = () => (
  <Icon>
    <rect x="7" y="3.5" width="10" height="17" />
  </Icon>
);
export const IconText = () => (
  <Icon>
    <path d="M5 6h14M12 6v13M9 19h6" />
  </Icon>
);
export const IconReplace = () => (
  <Icon>
    <path d="M19 12a7 7 0 1 1-2.05-4.95" />
    <path d="M19 4v4h-4" />
  </Icon>
);
export const IconForward = () => (
  <Icon>
    <rect x="8" y="8" width="12" height="12" />
    <path d="M5 16V5.5A1.5 1.5 0 0 1 6.5 4H16" />
  </Icon>
);
export const IconBackward = () => (
  <Icon>
    <rect x="4" y="4" width="12" height="12" />
    <path d="M19 8v10.5a1.5 1.5 0 0 1-1.5 1.5H8" />
  </Icon>
);
export const IconTrash = () => (
  <Icon>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12.5A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5L18 7M9 7V4h6v3" />
  </Icon>
);
export const IconBack = () => (
  <Icon>
    <path d="M15 5l-7 7 7 7" />
  </Icon>
);
export const IconPlus = () => (
  <Icon>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
export const IconMove = () => (
  <Icon>
    <path d="M4 9h15M15 5l4 4-4 4M20 16H5M9 12.5 5 16l4 3.5" />
  </Icon>
);
export const IconMinus = () => (
  <Icon>
    <path d="M5 12h14" />
  </Icon>
);
export const IconClose = () => (
  <Icon>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);
/** Check que se dibuja al aparecer (confirmación de Compartir y Guardar). */
export const IconCheckDraw = () => (
  <svg className="ph-check" width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M4 10.5 L8.5 15 L16 6" fill="none" stroke="currentColor" strokeWidth="2.5" />
  </svg>
);
