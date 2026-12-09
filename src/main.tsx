import { createRoot } from "react-dom/client";
import Konva from "konva";
// Fuentes empaquetadas con la app: no se pide nada a servidores de terceros.
// Tipografía de la marca LIBRAPHOTOS: Syne (interfaz y marca), IBM Plex Mono (datos) y Lora (bajada).
import "@fontsource-variable/syne";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "@fontsource/lora/latin-400-italic.css";
import { App } from "./App.tsx";
import "./styles.css";

// En el teléfono el lienzo de un carrusel largo mide miles de px de ancho: con densidad 3 superaría
// el máximo de memoria de un canvas en iOS. Con 2 se ve nítido y cabe con 20 diapositivas.
Konva.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

createRoot(document.getElementById("root")!).render(<App />);
