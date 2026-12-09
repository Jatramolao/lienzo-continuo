# Gafu

*Carruseles que continúan.* Gafu (画布) significa "lienzo". Publicada en [gafu.libraphotos.com](https://gafu.libraphotos.com).

Editor web gratuito para crear carruseles de Instagram con **continuidad entre diapositivas**: un único lienzo ancho que se corta en N imágenes de 1080 px, con plantillas de celdas que pueden cruzar los cortes.

- Todo se ejecuta en el navegador. No hay servidor, cuenta ni subida de archivos: **las fotos nunca salen del dispositivo**.
- Formatos: 1:1 (1080×1080), 4:5 (1080×1350) y 1,91:1 (1080×566), de 1 a 20 diapositivas.
- Plantillas de celdas con recorte, espacio y esquinas ajustables; capas libres con arrastre, escala y rotación.
- Dos pasos: **1. Color** (foto en grande, 7 Looks de un toque, intensidad, brillo, halación y grano; mantener presionada la foto muestra el original) y **2. Carrusel** (el lienzo, con el color ya aplicado). El color se aplica también al exportar, sobre el original.
- Plantillas de moda (Portada + detalles, Look + 2 detalles, Pasarela, Backstage → pasarela) y créditos (modelo, foto, diseño, evento) en la última diapositiva.
- Exporta una imagen JPG por diapositiva, o abre la hoja de compartir del móvil.

> Identidad visual: la de LIBRAPHOTOS (negro y blanco, ámbar `#F7A810`, violeta `#4B0082`; Syne, IBM Plex Mono y Lora; esquinas rectas). Los tokens están al inicio de `src/styles.css`.

## Desarrollo

Requiere Node.js 20.19 o superior (o 22.12+), por Vite 8.

```bash
npm install
npm run dev      # http://localhost:5174
npm test         # pruebas de geometría y plantillas
npm run build    # comprueba tipos y genera dist/
```

## Estructura

| Archivo | Contenido |
|---|---|
| `src/geometry.ts` | Modelo de coordenadas: lienzo continuo, ventanas de corte, encuadre de fotos en celdas. Funciones puras, compartidas por la vista previa y la exportación. |
| `src/templates.ts` | Plantillas de celdas (funciones puras que devuelven rectángulos). |
| `src/export.ts` | Renderiza cada diapositiva a su tamaño final; descarga y hoja de compartir. |
| `src/color/` | Motor de color traído de la app de presets: 7 Looks de un toque (preset + intensidad + Orton/Halación + grano). Se carga solo al elegir un Look. Ver `src/color/README.md`. |
| `src/ColorStep.tsx` | Paso 1: Color. |
| `src/credits.ts` | Créditos: posición, tamaño y dibujo, compartidos por la vista previa y la exportación. |
| `src/App.tsx` | Estado, pasos y editor del carrusel (React + Konva). |
| `src/ui.tsx` | Piezas de interfaz: marca, borde de película, selector de formato y de plantillas. |
| `src/styles.css` | Estilo "mesa de luz": tokens de color claro/oscuro, tira de película y diseño adaptable. |

Para añadir una plantilla, agrega un objeto a `TEMPLATES` en `src/templates.ts`. Las pruebas comprueban automáticamente que cubra el lienzo sin huecos ni solapes.

## Publicar en Cloudflare Pages

El resultado es un sitio estático (`dist/`), sin funciones de servidor.

1. Sube el repositorio a GitHub.
2. En Cloudflare, crea un proyecto de **Pages** conectado al repositorio.
3. Comando de build: `npm run build`. Directorio de salida: `dist`.

`public/_headers` define la caché de larga duración para `/assets/*` y cabeceras de seguridad básicas. Revisa los límites y términos vigentes de Cloudflare antes de publicar.

## Licencia

MIT, ver [LICENSE](LICENSE). Dependencias principales: React, Konva y react-konva (todas MIT).

Fuentes, empaquetadas con la app mediante Fontsource para no depender de servidores externos: Anybody, Familjen Grotesk y Martian Mono (todas SIL Open Font License 1.1).
