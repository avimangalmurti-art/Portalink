import { useLayoutEffect, useRef, type RefObject } from 'react';
import { readViewerMemory, updateViewerMemory } from './viewerMemory';
import { findProjectReadingPage, projectPageScrollTop, projectPageSelector } from './projectPageScroll';

/** Overview scroll belongs to the desktop stage or the mobile window. */
export function useDocumentReadingScroll(enabled: boolean, host: RefObject<HTMLElement | null>, memoryKey: string,
  initialPage?: number | null, initialAttachmentId?: string | null, scrollWithinHost = false) {
  const restoredLink = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    const stage = scrollWithinHost ? host.current : null;
    const scroller = stage ?? window;
    const scrollTop = () => stage?.scrollTop ?? window.scrollY;
    const linkedKey = initialPage ? JSON.stringify([memoryKey, initialAttachmentId ?? null, initialPage]) : null;
    let shouldOpenLink = linkedKey !== null && restoredLink.current !== linkedKey;
    let target = readViewerMemory(memoryKey).scrollTop ?? 0;
    let frame = 0, attempts = 0, restored = false;
    let observer: MutationObserver | undefined;
    let layoutObserver: ResizeObserver | undefined;
    let linkTimeout: number | undefined;
    const userInputs = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;
    const stopWaiting = () => {
      if (linkTimeout === undefined) return;
      window.clearTimeout(linkTimeout);
      linkTimeout = undefined;
      observer?.disconnect();
      observer = undefined;
      layoutObserver?.disconnect();
      layoutObserver = undefined;
      for (const input of userInputs) window.removeEventListener(input, stopOnInput, true);
    };
    const stopOnInput = () => {
      stopWaiting();
      cancelAnimationFrame(frame);
      shouldOpenLink = false;
      restoredLink.current = linkedKey;
      restored = true;
    };
    const scheduleRestore = () => {
      if (!frame) frame = requestAnimationFrame(restore);
    };
    const watchOrderedLayout = (surface: HTMLElement) => {
      if (linkTimeout !== undefined) return;
      if (typeof MutationObserver !== 'undefined') {
        observer = new MutationObserver(scheduleRestore);
        observer.observe(surface, { childList: true, subtree: true, attributes: true,
          attributeFilter: ['data-project-reading-part', 'data-project-page-number'] });
      }
      if (typeof ResizeObserver !== 'undefined') {
        // Earlier pages can adopt their intrinsic dimensions after the linked page mounts.
        layoutObserver = new ResizeObserver(scheduleRestore);
        if (stage) {
          for (const part of surface.children) layoutObserver.observe(part);
        } else {
          layoutObserver.observe(surface);
        }
      }
      for (const input of userInputs) window.addEventListener(input, stopOnInput, true);
      linkTimeout = window.setTimeout(() => {
        stopWaiting();
        shouldOpenLink = false;
        if (!restored) scheduleRestore();
      }, 20_000);
    };
    const restore = () => {
      frame = 0;
      const surface = host.current;
      if (!surface?.isConnected) return;
      if (shouldOpenLink && initialPage) {
        if (initialAttachmentId) watchOrderedLayout(surface);
        // Flattened grid sections have no layout box. Watch the actual pages as
        // they appear so changed dimensions above a deep link still retarget it.
        if (layoutObserver && stage?.hasAttribute('data-web-ordered-page-grid')) {
          for (const page of stage.querySelectorAll(projectPageSelector)) layoutObserver.observe(page);
        }
        const page = initialAttachmentId ? findProjectReadingPage(surface, initialAttachmentId, initialPage)
          : surface.querySelector<HTMLElement>(`[data-project-page-number="${initialPage}"]`);
        if (!page && initialAttachmentId) {
          // PDF pages may mount after a signed download or worker initialization.
          if (!observer && !layoutObserver) scheduleRestore();
          return;
        }
        if (!layoutObserver) stopWaiting();
        if (page) target = Math.max(0, stage
          ? stage.scrollTop + page.getBoundingClientRect().top - stage.getBoundingClientRect().top
          : projectPageScrollTop(surface, page));
      }
      scroller.scrollTo({ top: target, behavior: 'instant' });
      restored = Math.abs(scrollTop() - target) < 2 || attempts++ >= 30;
      if (restored && linkedKey) restoredLink.current = linkedKey;
      if (!restored) scheduleRestore();
    };
    scheduleRestore();
    const remember = () => {
      // A page renderer can commit its focused DOM before the parent receives
      // the focus-mode callback. The smaller scroll extent must not replace
      // the overview's saved position during that handoff.
      if (host.current?.hasAttribute('data-in-app-page-grid')
        && host.current.querySelector('[data-focused-page-scroll], [data-mobile-focused-view]')) return;
      if (restored && !host.current?.closest('.screen-exit') && !host.current?.closest('[data-mobile-project-view]')?.querySelector('[data-mobile-focused-view]')) {
        updateViewerMemory(memoryKey, { scrollTop: scrollTop() });
      }
    };
    scroller.addEventListener('scroll', remember, { passive: true });
    return () => { stopWaiting(); cancelAnimationFrame(frame); scroller.removeEventListener('scroll', remember); };
  }, [enabled, host, memoryKey, initialPage, initialAttachmentId, scrollWithinHost]);
}
