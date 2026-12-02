import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CheckIcon, ContrastIcon, MoonIcon, SunIcon, XIcon } from 'lucide-react';
import { AppearanceSwitch } from '../components/ui/AppearanceSwitch';
import { InterfaceIcon } from '../components/ui/InterfaceIcon';
import { ModalPortal } from '../components/ui/ModalPortal';
import { useModalFocus } from '../hooks/useModalFocus';
import { usePresentation } from '../presentation/usePresentation';
import { positionAnchoredMenu } from '../utils/anchoredMenu';
import './mobile/catalogue-appearance.css';

export type MobileCatalogueAppearanceProps = {
  theme: 'light' | 'dark';
  onThemeChange: (theme: 'light' | 'dark') => void;
  highContrast: boolean;
  onHighContrastChange: (value: boolean) => void;
  active?: boolean;
  scope: string;
};

/** The shared catalogue owns its appearance state; this is only its mobile control. */
export function MobileCatalogueAppearance({ theme, onThemeChange, highContrast, onHighContrastChange, active = true, scope }: MobileCatalogueAppearanceProps) {
  const mobile = usePresentation() === 'mobile';
  const [openedScope, setOpenedScope] = useState<string | null>(null);
  const open = mobile && active && openedScope === scope;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const id = useId(), titleId = `${id}-title`, contrastId = `${id}-contrast`, helperId = `${id}-contrast-help`;
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number; width: number } | null>(null);
  const close = useCallback(() => { setOpenedScope(null); setPosition(null); }, []);

  // Closing a retained screen or changing creator must not leave a dormant popup
  // that reappears on return. Appearance choices themselves do not dismiss it.
  useEffect(() => { close(); }, [active, mobile, scope, close]);
  useModalFocus(open && position !== null, dialogRef, close, true);

  useLayoutEffect(() => {
    const trigger = triggerRef.current, dialog = dialogRef.current;
    if (!open || !trigger || !dialog) return;
    const viewport = window.visualViewport;
    const update = () => {
      const x = viewport?.offsetLeft ?? 0, y = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth, height = viewport?.height ?? window.innerHeight;
      const anchor = trigger.getBoundingClientRect();
      if (!trigger.isConnected || !trigger.getClientRects().length || trigger.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit') || anchor.bottom <= y || anchor.top >= y + height || anchor.right <= x || anchor.left >= x + width) {
        close();
        return;
      }
      // Measure at the actual visible width, including pinch zoom and embedded
      // browser chrome, before choosing a side of the trigger.
      const panelWidth = Math.max(0, Math.min(280, width - 16));
      dialog.style.width = `${panelWidth}px`;
      const next = positionAnchoredMenu(
        { right: anchor.right - x, top: anchor.top - y, bottom: anchor.bottom - y },
        dialog.offsetWidth, dialog.scrollHeight + dialog.offsetHeight - dialog.clientHeight,
        width, height,
      );
      setPosition({ left: next.left + x, top: next.top + y, maxHeight: next.maxHeight, width: panelWidth });
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target) && !trigger.contains(event.target)) close();
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(trigger);
    observer.observe(dialog);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    return () => {
      observer.disconnect();
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
    };
  }, [open, close]);

  if (!mobile) return null;
  return <>
    <button key={scope} ref={triggerRef} type="button" className="mobile-catalogue-appearance-trigger"
      aria-label="Catalogue appearance" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      disabled={!active} onClick={() => { if (open) close(); else { setPosition(null); setOpenedScope(scope); } }}>
      <InterfaceIcon icon={ContrastIcon} size="xl" />
    </button>
    {open && <ModalPortal>
      <div id={id} ref={dialogRef} className="mobile-catalogue-appearance" data-presentation="mobile" data-public-catalogue-appearance=""
        role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        style={position ?? { visibility: 'hidden' }}>
        <header className="mobile-catalogue-appearance-heading">
          <h2 id={titleId}>Appearance</h2>
          <button type="button" aria-label="Close appearance" onClick={close}><InterfaceIcon icon={XIcon} size="xl" /></button>
        </header>
        <fieldset className="mobile-catalogue-theme">
          <legend>Theme</legend>
          <div className="mobile-catalogue-theme-choices">
            {(['light', 'dark'] as const).map(value => <button key={value} type="button" aria-pressed={theme === value} onClick={() => onThemeChange(value)}>
              <InterfaceIcon icon={value === 'light' ? SunIcon : MoonIcon} size="lg" />
              <span>{value === 'light' ? 'Light' : 'Dark'}</span>
              {theme === value && <InterfaceIcon icon={CheckIcon} size="sm" keepColor className="mobile-catalogue-theme-check" />}
            </button>)}
          </div>
        </fieldset>
        <div className="mobile-catalogue-contrast" role="group" aria-describedby={helperId}>
          <div><label htmlFor={contrastId}>High Contrast</label><p id={helperId}>Stronger text and borders</p></div>
          <AppearanceSwitch id={contrastId} label="High Contrast" isOn={highContrast} onToggle={() => onHighContrastChange(!highContrast)} />
        </div>
      </div>
    </ModalPortal>}
  </>;
}
