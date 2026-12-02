import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useDialogViewport } from '../../hooks/useDialogViewport';
import { useModalFocus } from '../../hooks/useModalFocus';

/** Expand the existing media DOM; the audio clock and muted visual never move. */
export function createProjectAudioFullscreen(stage: HTMLElement, changed: (expanded: boolean) => void) {
  const doc = stage.ownerDocument;
  let live = true, wanted = false, generation = 0;
  let mode: 'native' | 'popover' | 'viewport' | null = null;
  const marked: Array<{ element: HTMLElement; previous: string | null }> = [];
  const releaseAncestors = () => {
    for (const { element, previous } of marked.splice(0)) {
      if (previous === null) element.removeAttribute('data-project-audio-expanded-ancestor');
      else element.setAttribute('data-project-audio-expanded-ancestor', previous);
    }
  };
  const nativeExit = () => {
    if (doc.fullscreenElement !== stage) return;
    try { void Promise.resolve(doc.exitFullscreen()).catch(() => undefined); } catch { /* Browser exit owns its final state. */ }
  };
  const clear = (notify = true) => {
    generation++; wanted = false;
    if (mode === 'popover') {
      try { stage.hidePopover(); } catch { /* Already closed by the browser. */ }
      stage.removeAttribute('popover');
    }
    mode = null;
    releaseAncestors();
    stage.removeAttribute('data-project-audio-expanded');
    stage.removeAttribute('data-project-audio-expansion-mode');
    if (notify && live) changed(false);
    nativeExit();
  };
  const setMode = (next: NonNullable<typeof mode>) => {
    releaseAncestors();
    mode = next;
    stage.setAttribute('data-project-audio-expansion-mode', next);
    if (next !== 'viewport') return;
    // Older browsers without popovers need to escape the reader's transformed
    // containing blocks without reparenting or recreating either native player.
    for (let parent = stage.parentElement; parent && parent !== doc.documentElement; parent = parent.parentElement) {
      const style = doc.defaultView?.getComputedStyle(parent);
      if (!style || ![style.transform, style.perspective, style.filter, style.backdropFilter].some(value => value && value !== 'none')
        && !/transform|perspective|filter/.test(style.willChange) && !/layout|paint|strict|content/.test(style.contain)
        && style.contentVisibility !== 'auto') continue;
      marked.push({ element: parent, previous: parent.getAttribute('data-project-audio-expanded-ancestor') });
      parent.setAttribute('data-project-audio-expanded-ancestor', '');
    }
  };
  const fallback = () => {
    if (!live || !wanted) return;
    if (typeof stage.showPopover === 'function') {
      try {
        stage.setAttribute('popover', 'manual');
        stage.showPopover();
        setMode('popover');
        return;
      } catch { stage.removeAttribute('popover'); }
    }
    setMode('viewport');
  };
  const syncNative = () => {
    if (doc.fullscreenElement === stage) {
      if (!live || !wanted) nativeExit();
      else setMode('native');
    } else if (mode === 'native') clear();
  };
  const syncPopover = (event: Event) => {
    if (wanted && mode === 'popover' && 'newState' in event && event.newState === 'closed' && !stage.matches(':popover-open')) clear();
  };
  doc.addEventListener('fullscreenchange', syncNative);
  stage.addEventListener('toggle', syncPopover);
  return {
    enter() {
      if (!live || wanted || !stage.isConnected || doc.fullscreenElement && !doc.fullscreenElement.contains(stage)) return;
      wanted = true;
      const request = ++generation;
      stage.setAttribute('data-project-audio-expanded', 'true');
      setMode('viewport');
      changed(true);
      if (typeof stage.requestFullscreen !== 'function') { fallback(); return; }
      // Call synchronously inside the user's gesture, before awaiting anything.
      try {
        void Promise.resolve(stage.requestFullscreen()).then(() => {
          if (!live || !wanted) { nativeExit(); return; }
          if (request === generation) {
            if (doc.fullscreenElement === stage) setMode('native');
            else fallback();
          }
        }, () => { if (live && wanted && request === generation) fallback(); });
      } catch { fallback(); }
    },
    exit: () => clear(),
    dispose() {
      live = false;
      clear(false);
      doc.removeEventListener('fullscreenchange', syncNative);
      stage.removeEventListener('toggle', syncPopover);
    },
  };
}

export function useProjectAudioFullscreen(enabled: boolean) {
  const [expanded, setExpanded] = useState(false);
  const stageRef = useDialogViewport<HTMLElement>(enabled && expanded);
  const controller = useRef<ReturnType<typeof createProjectAudioFullscreen> | null>(null);
  const exit = useCallback(() => controller.current?.exit(), []);
  useModalFocus(enabled && expanded, stageRef, exit, true);
  useLayoutEffect(() => {
    if (!enabled || !stageRef.current) { setExpanded(false); return; }
    const current = createProjectAudioFullscreen(stageRef.current, setExpanded);
    controller.current = current;
    return () => { controller.current = null; current.dispose(); };
  }, [enabled, stageRef]);
  const toggle = useCallback(() => {
    if (expanded) controller.current?.exit();
    else controller.current?.enter();
  }, [expanded]);
  return { stageRef, expanded: enabled && expanded, toggle };
}
