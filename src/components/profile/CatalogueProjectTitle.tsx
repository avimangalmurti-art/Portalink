import React, { useLayoutEffect, useRef, useState } from 'react';
import { fitCatalogueProjectTitle } from './catalogueTitleFit';

/** The full title stays accessible even when the caller omits its tooltip. */
export function CatalogueProjectTitle({ title, showTooltip = true }: { title: string; showTooltip?: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState({ title, text: title });
  useLayoutEffect(() => {
    const heading = headingRef.current;
    const measure = measureRef.current;
    if (!heading || !measure) return;
    let disposed = false;
    let frame: number | null = null;
    const previewHost = heading.closest<HTMLElement>('.catalogue-project-grid');
    const update = () => {
      if (disposed || previewHost?.hasAttribute('data-catalogue-zoom-preview')) return;
      const width = heading.clientWidth - (parseFloat(getComputedStyle(heading).paddingInlineEnd) || 0);
      if (width <= 0) return;
      const text = fitCatalogueProjectTitle(title, candidate => {
        measure.textContent = candidate;
        return measure.getBoundingClientRect().width <= width + .5;
      });
      measure.textContent = '';
      setVisible(previous => previous.title === title && previous.text === text ? previous : { title, text });
    };
    const scheduleUpdate = () => {
      if (!previewHost) { update(); return; }
      if (disposed || previewHost.hasAttribute('data-catalogue-zoom-preview') || frame !== null) return;
      frame = window.requestAnimationFrame(() => { frame = null; update(); });
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleUpdate);
    observer?.observe(heading);
    const previewObserver = previewHost && typeof MutationObserver !== 'undefined' ? new MutationObserver(scheduleUpdate) : null;
    if (previewHost) previewObserver?.observe(previewHost, { attributes: true, attributeFilter: ['data-catalogue-zoom-preview'] });
    void document.fonts?.ready.then(scheduleUpdate);
    document.fonts?.addEventListener('loadingdone', scheduleUpdate);
    return () => {
      disposed = true;
      observer?.disconnect();
      previewObserver?.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
      document.fonts?.removeEventListener('loadingdone', scheduleUpdate);
    };
  }, [title]);
  return <h3 ref={headingRef} className="mobile-project-info-title catalogue-project-title" title={showTooltip ? title : undefined} aria-label={title}>
    <span aria-hidden="true">{visible.title === title ? visible.text : title}</span>
    <span ref={measureRef} aria-hidden="true" className="catalogue-project-title-measure" />
  </h3>;
}
