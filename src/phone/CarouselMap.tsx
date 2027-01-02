// El carrusel completo en una franja bajo el lienzo: se ve el conjunto, se salta a cualquier
// diapositiva con un toque y se agregan o quitan al final.
import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import { PRESETS } from "../geometry.ts";
import { useMedia } from "../ui.tsx";
import { CarouselThumb, type ThumbContent } from "./CarouselThumb.tsx";
import { IconMinus, IconPlus } from "./icons.tsx";

/** Alto de la franja: en un teléfono alto sobra espacio bajo el lienzo. */
const HEIGHT = { normal: 50, tall: 66 };
/** Ancho de cada diapositiva respecto del alto: las apaisadas quedan más bajas en vez de ocupar toda la franja. */
const MAX_RATIO = 1.1;

export interface MapHandle {
  /** Marca lo que se ve en el lienzo, en diapositivas. */
  setView: (start: number, span: number) => void;
}

export function CarouselMap({
  ref,
  slideCount,
  max,
  current,
  onShow,
  onSlideCount,
  ...content
}: ThumbContent & {
  ref: Ref<MapHandle>;
  slideCount: number;
  max: number;
  current: number;
  onShow: (i: number) => void;
  onSlideCount: (n: number) => void;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLSpanElement>(null);
  const view = useRef({ start: 0, span: 1 });
  const p = PRESETS[content.preset];
  const height = useMedia("(orientation: portrait) and (min-height: 740px)") ? HEIGHT.tall : HEIGHT.normal;
  const slideW = Math.round(height * Math.min(MAX_RATIO, p.width / p.height));
  const total = slideW * slideCount;

  const place = () => {
    const mark = markRef.current;
    const strip = stripRef.current;
    if (!mark || !strip) return;
    const left = Math.max(0, view.current.start * slideW);
    const right = Math.min(total, (view.current.start + view.current.span) * slideW);
    mark.style.transform = `translateX(${left}px)`;
    mark.style.width = `${Math.max(0, right - left)}px`;
    // Con muchas diapositivas la franja acompaña a lo que se está viendo.
    if (strip.scrollWidth > strip.clientWidth) strip.scrollLeft = (left + right - strip.clientWidth) / 2;
  };
  useImperativeHandle(ref, () => ({
    setView: (start, span) => {
      view.current = { start, span };
      place();
    },
  }));
  useLayoutEffect(place, [slideW, slideCount]);

  return (
    <div className="ph-map">
      <nav ref={stripRef} className="ph-map-strip" aria-label="Diapositivas">
        <div className="ph-map-inner" style={{ width: total }}>
          <CarouselThumb {...content} slideCount={slideCount} width={total} className="ph-map-img" />
          {Array.from({ length: slideCount }, (_, i) => (
            <button
              key={i}
              type="button"
              className="ph-map-slide"
              style={{ width: slideW, height }}
              aria-label={`Ir a la diapositiva ${i + 1}`}
              aria-current={i === current || undefined}
              onClick={() => onShow(i)}
            />
          ))}
          <span ref={markRef} className="ph-map-mark" aria-hidden="true" />
        </div>
      </nav>
      <div className="ph-map-count" role="group" aria-label="Número de diapositivas">
        <button type="button" className="ph-sq" aria-label="Quitar la última diapositiva" disabled={slideCount <= 1} onClick={() => onSlideCount(slideCount - 1)}>
          <IconMinus />
        </button>
        <output aria-live="polite">{slideCount}</output>
        <button type="button" className="ph-sq" aria-label="Añadir una diapositiva" disabled={slideCount >= max} onClick={() => onSlideCount(slideCount + 1)}>
          <IconPlus />
        </button>
      </div>
    </div>
  );
}
