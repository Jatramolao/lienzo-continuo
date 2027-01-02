# Gafu

Gafu (画布) significa "lienzo". Publicada en [gafu.libraphotos.com](https://gafu.libraphotos.com).

Editor web gratuito para crear carruseles de Instagram con **continuidad entre diapositivas**: un único lienzo ancho que se corta en N imágenes de 1080 px, con plantillas de celdas que pueden cruzar los cortes.

- Todo se ejecuta en el navegador. No hay servidor, cuenta ni subida de archivos: **las fotos nunca salen del dispositivo**.
- Formatos: 1:1 (1080×1080), 4:5 (1080×1350) y 1,91:1 (1080×566), de 1 a 20 diapositivas.
- Plantillas de celdas con recorte, espacio y esquinas ajustables; capas libres con arrastre, escala y rotación.
- Dos pasos: **1. Color** (foto en grande, 7 Looks de un toque, intensidad, brillo, halación y grano; mantener presionada la foto muestra el original) y **2. Carrusel** (el lienzo, con el color ya aplicado). El color se aplica también al exportar, sobre el original.
- Plantillas de moda (Portada + detalles, Look + 2 detalles, Pasarela, Backstage → pasarela) y créditos (modelo, foto, diseño, evento) en la última diapositiva.
- Las fotos que no caben en la plantilla quedan "sin ubicar", nunca encima de otras; en el panel Fotos (teléfono) o en la bandeja (escritorio) se cambian de lugar.
- En el teléfono el lienzo manda: se recorre deslizando, un mapa muestra el carrusel completo y el panel se pliega. Una foto elegida se encuadra con un dedo y se acerca con dos (las sueltas, además, giran). Atrás cierra lo último que se abrió y lo que se quita se puede deshacer.
- En escritorio ocupa toda la ventana: lienzo con zoom y desplazamiento, bandeja de fotos con arrastre y un panel que muestra solo lo que se puede hacer con lo elegido.
- Exporta una imagen JPG por diapositiva, sueltas o en un .zip, o abre la hoja de compartir del móvil.
- Salida a 1080 px de ancho (Instagram) o, como opción, en alta resolución a 2160 px (portafolio, impresión o archivo).
- Cada JPG lleva la hora de exportación con un segundo de diferencia (`src/exif.ts`), para que la galería los ordene como el carrusel. No conserva otros datos de la foto original.

> Identidad visual: la de LIBRAPHOTOS (negro y blanco, ámbar `#F7A810`; Syne, IBM Plex Mono y Lora; esquinas rectas), siempre en oscuro. Los tokens están al inicio de `src/styles.css`; los del escritorio, en `src/desktop/desktop.css`.

## Desarrollo

Requiere Node.js 20.19 o superior (o 22.12+), por Vite 8.

```bash
npm install
npm run dev      # http://localhost:5174
npm test         # pruebas de las funciones puras
npm run build    # comprueba tipos y genera dist/
npm run telefono # abre la app en Chrome con pantallas y dedos de teléfono, y revisa tamaños y gestos
npm run recorridos # arma carruseles completos en Chrome y compara lo exportado con lo que se veía
```

## Estructura

| Archivo | Contenido |
|---|---|
| `src/geometry.ts` | Modelo de coordenadas: lienzo continuo, ventanas de corte, encuadre de fotos en celdas. Funciones puras, compartidas por la vista previa y la exportación. |
| `src/templates.ts` | Plantillas de celdas (funciones puras que devuelven rectángulos). |
| `src/arrange.ts` | Reparto de fotos: celdas, fotos sin ubicar (las que no caben en la plantilla) y fotos sueltas. Funciones puras. |
| `src/PhotoBoard.tsx` | Panel Fotos del teléfono: orden del carrusel. En escritorio es la bandeja (`desktop/Tray.tsx`). |
| `src/export.ts` | Renderiza cada diapositiva a su tamaño final; descarga y hoja de compartir. |
| `src/color/` | Motor de color traído de la app de presets: 7 Looks de un toque (preset + intensidad + Orton/Halación + grano). Se carga solo al elegir un Look. Ver `src/color/README.md`. |
| `src/zip.ts` | .zip sin compresión para descargar el carrusel en un archivo. |
| `src/credits.ts` | Créditos: posición, tamaño y dibujo, compartidos por la vista previa y la exportación. |
| `src/App.tsx` | Estado del carrusel y pasos. Las pantallas son `src/phone/` o `src/desktop/`. |
| `src/ui.tsx` | Piezas de interfaz compartidas: marca, selector de formato y de plantillas, deslizador. |
| `src/phone/` | Interfaz de teléfono: Color (`PhoneColor`), Carrusel (`PhoneCarousel`), lienzo (`PhoneCanvas`, con sus cuentas en `layout.ts`), mapa (`CarouselMap`), Exportar (`ExportSheet`) y sus estilos (`phone.css`). `iphoneRules.ts` lista lo que no funciona en iPhone. |
| `src/desktop/` | Interfaz de escritorio y tablet: marco (`Shell`), lienzo (`Canvas`, con las cuentas de zoom en `view.ts`), bandeja (`Tray`), panel (`Panel`), Color y Exportar. |
| `src/stageNodes.tsx` | Celdas y fotos sueltas en Konva, compartidas por ambas interfaces. |
| `src/styles.css` | Tokens y controles compartidos. |
| `scripts/recorridos.mjs` | Recorridos completos en teléfono y escritorio: ir y volver, agregar, quitar, llegar a 20 diapositivas, quedarse sin fotos y acciones al azar. Corre en GitHub en cada PR. Acepta nombres: `node scripts/recorridos.mjs escritorio azar7`. |
| `scripts/navegador.mjs` | Lo que comparten las dos revisiones en navegador. |
| `scripts/telefono.mjs` | Revisión de la versión de teléfono en un navegador: la corren GitHub en cada PR y el hook de cierre de Claude Code. |
| `privacidad.html` | Política de privacidad: página aparte y sin JavaScript, con `src/privacidad.css`. |

Para añadir una plantilla, agrega un objeto a `TEMPLATES` en `src/templates.ts`. Las pruebas comprueban automáticamente que cubra el lienzo sin huecos ni solapes.

## Publicar

Publicada en Vercel (proyecto "gafu"): cada unión a `main` se publica en gafu.libraphotos.com y cada PR genera una vista previa. Es un sitio estático (`dist/`), sin funciones de servidor. Comando de build: `npm run build`; directorio de salida: `dist`.

`vercel.json` define la caché de larga duración para `/assets/*` y cabeceras de seguridad básicas.

## Licencia

MIT, ver [LICENSE](LICENSE). Dependencias principales: React, Konva y react-konva (todas MIT).

Fuentes, empaquetadas con la app mediante Fontsource para no depender de servidores externos: Syne, IBM Plex Mono y Lora (todas SIL Open Font License 1.1).
