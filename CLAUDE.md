# Gafu

App web gratuita de Libraphotos para crear carruseles de Instagram desde el teléfono: primero el color, después el carrusel. Publicada en [gafu.libraphotos.com](https://gafu.libraphotos.com). Repo: `Jatramolao/lienzo-continuo` (público).

Gafu reúne dos trabajos: el editor de carruseles ("Lienzo continuo") y las recetas de color que se prepararon en `presets-fotos` (repo `editorial-color-grades`). **Las recetas viven aquí**; aquel repo quedó como antecedente.

- Uso, estructura del código y publicación: `README.md`.
- Mediciones, investigación y próximos pasos: `docs/hoja-de-ruta.md`.
- Marca: `LIBRAPHOTOS_MASTER.md`, en la carpeta LIBRAPHOTOS.

El repo es público: aquí no van datos de clientes, precios ni estrategia.

## Reglas que evitan errores

- **No usar `ctx.filter`.** iOS no lo soporta y no avisa: el efecto simplemente no se ve en iPhone. Todo desenfoque pasa por `src/color/blur.ts`. Chromium con tamaño de teléfono no sirve para detectarlo; para simular un iPhone: `Object.defineProperty(CanvasRenderingContext2D.prototype, 'filter', { get: () => 'none', set() {} })`.
- **No renombrar los `id` de los presets** (`gucci`, `vogue`…): `processor.ts` los usa como clave. Lo que ve el público es `name`, `ref` y `slug`.
- **El público no ve nombres de personas, películas ni marcas ajenas.** `ref` describe el look: sombras, luces, piel, contraste.
- **La vista previa y la exportación usan el mismo camino** (`pipeline.ts`). El grano es determinista, así que lo que se ve es lo que se exporta.
- **Las fotos nunca salen del dispositivo.** Sin servidor ni cuentas. Si cambia lo que se guarda o se envía, actualizar `privacidad.html` y su fecha en el mismo PR.
- **El teléfono se revisa con `npm run telefono`**, que abre la app en Chrome con pantallas y dedos simulados. Si falla un tamaño o un gesto, se arregla la interfaz, no el umbral. Chrome no es un iPhone: lo que allá no funciona (`vh`, `:hover` al tocar, funciones que Safari no tiene) está en `src/phone/iphoneRules.ts`.
- **Ninguna acción puede perder una foto.** `npm run recorridos` arma carruseles completos (ida y vuelta, 20 diapositivas, quedarse sin fotos, acciones al azar) con fotos de colores lisos, para saber cuál es cuál en lo exportado. Tarda cerca de un minuto: correrla al tocar `App.tsx`, `arrange.ts`, `images.ts` o la exportación.
- **Una copia que ya se mostró se libera solo desde `images.ts`.** El lienzo puede tener un cuadro pendiente que todavía la usa, y una foto puede llegar entre que se dibuja y se limpia.
- **En el lienzo del teléfono solo la foto elegida escucha toques** (`listening`): así deslizar sobre las demás recorre el carrusel. El `Stage` cubre solo las diapositivas cercanas; con uno del ancho completo, acercar una foto en un carrusel de 20 diapositivas se traba.
- **Carga inicial bajo ~300 KB.** El motor de color se carga solo cuando hace falta.
- `main` se publica solo en Vercel: cada cambio va en una rama con su PR.

## Antes de unir un PR

1. Las pruebas de GitHub en verde (`.github/workflows/pruebas.yml`: `npm test`, `npm run build`, la revisión de teléfono y los recorridos).
2. `/code-review` sobre el PR. Además de errores, revisar que se cumplan las reglas de arriba.
3. `/security-review` si el PR toca dependencias, `vercel.json`, privacidad o el manejo de las fotos.
4. Juan prueba la vista previa y aprueba la unión.

Dos hooks de Claude Code ayudan en el camino (`.claude/settings.json`): uno bloquea, al editar `src/`, lo que en iPhone falla sin avisar (`ctx.filter` y las reglas de `iphoneRules.ts`); el otro corre las pruebas y la revisión de teléfono al terminar, si algo cambió desde la última vez que pasaron. Para la segunda hace falta `npm install` y Chrome; sin ellos avisa y queda para GitHub.

## Color

Orden: preset + intensidad (Worker) → Orton → Halación → grano. El color se aplica a todo el carrusel; todavía no se puede cambiar por foto.

### Looks: lo que ve el público (`src/color/looks.ts`)

Un Look es una receta que combina un preset con intensidad, grano y brillo. Cambiar una receta no toca `processor.ts`. El orden va de lo que favorece a casi cualquier foto a lo de más carácter.

| # | Look | Preset | Intensidad | Grano | Orton | Halación | Tilt |
|---|---|---|---|---|---|---|---|
| 1 | Piel Real | `lindbergh` (02) | 90 | fine | 12 | 0 | 0 |
| 2 | Pasarela Noche | `bourdin` (03) | 85 | medium | 0 | 30 | 0 |
| 3 | Backstage | `cinestill` (13) | 80 | medium | 0 | 20 | 0 |
| 4 | Negro Editorial | `vogue` (05) | 100 | fine | 0 | 0 | 0 |
| 5 | Etéreo | `roversi` (04) | 75 | fine | 30 | 0 | 0 |
| 6 | Sala Ámbar | `blade` (09) | 85 | fine | 0 | 25 | 0 |
| 7 | Plata Cruda | `bleach` (07) | 85 | medium | 0 | 0 | 0 |

Aprobados por Juan, nombres y recetas (31 dic 2026). La persona puede ajustar intensidad, brillo (Orton), halación y grano.

### Presets: la base de los Looks (`src/color/presets.ts`)

Hay 15; los Looks usan 7. Los otros 8 no aparecen en la app y sirven como material para Looks nuevos.

| # | ID (interno) | Nombre (público) | Grupo | slug export | Intensidad | Grano |
|---|-----|--------|------|------|-----------|-------|
| 01 | `gucci` | Ámbar Cálido | editorial | `ambar-calido` | 85% | none |
| 02 | `lindbergh` | Piel Real | editorial | `piel-real` | 90% | fine |
| 03 | `bourdin` | Graphic Drama | editorial | `graphic-drama` | 85% | none |
| 04 | `roversi` | Etéreo | editorial | `etereo` | 80% | medium |
| 05 | `vogue` | Editorial B&N | editorial | `editorial-byn` | 100% | fine |
| 06 | `dior` | Couture Fría | editorial | `couture-fria` | 90% | none |
| 07 | `bleach` | Bleach · Plata | cine | `bleach-plata` | 90% | none |
| 08 | `split` | Split Tone · Cine | cine | `split-cine` | 85% | none |
| 09 | `blade` | Niebla Ámbar | cine | `niebla-ambar` | 88% | none |
| 10 | `wong` | Rojo Íntimo | cine | `rojo-intimo` | 85% | none |
| 11 | `wes` | Pastel Brutalista | cine | `pastel-brutalista` | 82% | none |
| 12 | `portra` | Negativo Cálido 400 | film | `negativo-calido` | 88% | fine |
| 13 | `cinestill` | Tungsteno 800 | film | `tungsteno-800` | 85% | medium |
| 14 | `hp5` | Monocromo Clásico | film | `monocromo-clasico` | 95% | medium |
| 15 | `fuji` | Negativo Frío 160 | film | `negativo-frio` | 85% | fine |

El motor también incluye Tilt-Shift (`optics.ts`), que Gafu no usa hoy.

### Desenfoque (`blur.ts`)

Gaussiano de 3 cajas en RGBA premultiplicado, con reducción según el radio (σ ≥ 6 → 1/2, ≥ 24 → 1/4, ≥ 48 → 1/8). Comparado con el desenfoque nativo de Chromium con los tres efectos al 100: diferencia media de 1,6 a 1,9 niveles sobre 255.

## Decisiones de Juan

- El escritorio ocupa toda la ventana, siempre en oscuro: lienzo al centro, fotos abajo y un panel a la derecha según lo elegido (1 ene 2027).
- Se exporta a 1080 px (Instagram) o 2160 px (alta resolución). Cada JPG lleva una hora correlativa para conservar el orden; si Instagram igual las desordena, no depende de Gafu (1 ene 2027).
- Los 7 Looks quedan como están (31 dic 2026).
- El correo de contacto de `privacidad.html` es el definido por ahora (31 dic 2026).
- Gafu es un proyecto propio, con nombre y dominio definidos (8 dic 2026).
- Sin firma Libra como preset, sin venta de presets ni packs `.cube`, y sin analítica (5 dic 2026).

## Pendiente

- Juan la probó en su teléfono y por ahora está bien (31 dic 2026). Falta probar en Android y medir el caso exigente: 12 fotos de 12 Mpx y tiempo de exportación.
- Antes del 15 de octubre de 2027, cuando empieza a regir la Ley 21.719: revisar `privacidad.html`, que deberá nombrar al responsable y su representante.
- Después: guardar proyectos (IndexedDB), deshacer y texto.

### Ideas traídas de presets-fotos (sin aprobar)

- Segundo botón para compartir cuando iOS bloquea el menú porque la exportación tardó (`save.ts` en aquel repo).
- Enfoque suave al exportar: `blurForSharpen` ya está en `blur.ts`, sin uso.
- Looks nuevos a partir de los 8 presets sin usar.
