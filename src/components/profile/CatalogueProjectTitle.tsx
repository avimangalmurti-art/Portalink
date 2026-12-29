import React, { useLayoutEffect, useRef, useState } from 'react';
import { fitCatalogueProjectTitle } from './catalogueTitleFit';

/** The full title remains the accessible heading and native tooltip. */
export function CatalogueProjectTitle({ title }: { title: string }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState({ title, text: title });
  useLayoutEffect(() => {
    const heading = headingRef.current;
    const measure = measureRef.current;
    if (!heading || !measure) return;
    let disposed = false;
    const update = () => {
      if (disposed) return;
      const width = heading.clientWidth - (parseFloat(getComputedStyle(heading).paddingInlineEnd) || 0);
      if (width <= 0) return;
      const text = fitCatalogueProjectTitle(title, candidate => {
        measure.textContent = candidate;
        return measure.getBoundingClientRect().width <= width + .5;
      });
      measure.textContent = '';
      setVisible(previous => previous.title === title && previous.text === text ? previous : { title, text });
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(heading);
    void document.fonts?.ready.then(update);
    document.fonts?.addEventListener('loadingdone', update);
    return () => {
      disposed = true;
      observer?.disconnect();
      document.fonts?.removeEventListener('loadingdone', update);
    };
  }, [title]);
  return <h3 ref={headingRef} className="mobile-project-info-title catalogue-project-title" title={title} aria-label={title}>
    <span aria-hidden="true">{visible.title === title ? visible.text : title}</span>
    <span ref={measureRef} aria-hidden="true" className="catalogue-project-title-measure" />
  </h3>;
}
