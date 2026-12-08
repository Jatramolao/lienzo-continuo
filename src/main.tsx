import { createRoot } from "react-dom/client";
import Konva from "konva";
// Fuentes empaquetadas con la app: no se pide nada a servidores de terceros.
import "@fontsource-variable/anybody/standard.css";
import "@fontsource-variable/familjen-grotesk";
import "@fontsource-variable/martian-mono/standard.css";
import { App } from "./App.tsx";
import "./styles.css";

// En el teléfono el lienzo de un carrusel largo mide miles de px de ancho: con densidad 3 superaría
// el máximo de memoria de un canvas en iOS. Con 2 se ve nítido y cabe con 20 diapositivas.
Konva.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

createRoot(document.getElementById("root")!).render(<App />);
