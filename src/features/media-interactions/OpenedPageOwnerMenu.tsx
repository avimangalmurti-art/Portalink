import React, { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { MoreHorizontalIcon } from 'lucide-react';
import { InterfaceIcon } from '../../components/ui/InterfaceIcon';
import { useMenuFocus } from '../../hooks/useMenuFocus';
import { useModalFocus } from '../../hooks/useModalFocus';
import './opened-page-owner-menu.css';

export type OpenedPageOwnerAction = {
  id: string;
  label: string;
  onAction: () => void | Promise<void>;
  disabled?: boolean;
};

/** Existing owner capabilities, kept inside the opened page's focus/inert boundary. */
export function OpenedPageOwnerMenu({ scope, actions }: { scope: string; actions: OpenedPageOwnerAction[] }) {
  const [openScope, setOpenScope] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const hasActions = actions.length > 0;
  const open = hasActions && openScope === scope;
  const close = () => setOpenScope(null);
  const focus = useMenuFocus({ open, menuRef: menu, triggerRef: trigger,
    onOpen: () => setOpenScope(scope), onClose: close });
  // The parent page also consumes Escape during capture. Register this menu as
  // its child so the first Escape dismisses only these actions.
  useModalFocus(open, menu, close, true);
  useEffect(() => setOpenScope(null), [scope, hasActions]);
  useEffect(() => {
    if (!open) return;
    // Dismiss before the parent dialog's capture handler computes Tab order.
    // Native Tab then continues from More within the page, rather than cycling
    // through this temporary child focus layer.
    const tab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !(event.target instanceof Element) || !menu.current?.contains(event.target)) return;
      flushSync(() => setOpenScope(null));
      trigger.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', tab, true);
    return () => window.removeEventListener('keydown', tab, true);
  }, [open]);

  if (!hasActions) return null;
  return <div className="opened-page-owner-menu-anchor" data-opened-page-owner-menu-anchor="">
    <button ref={trigger} type="button" className="media-item-action opened-page-owner-menu-trigger"
      data-opened-page-action="more" aria-label="More page actions" aria-haspopup="menu"
      aria-expanded={open} aria-controls={open ? menuId : undefined}
      onKeyDown={focus.onTriggerKeyDown} onClick={() => setOpenScope(open ? null : scope)}>
      <InterfaceIcon icon={MoreHorizontalIcon} size="sm" weight="regular" keepColor stroke="currentColor" />
    </button>
    {open && <div ref={menu} id={menuId} role="menu" aria-label="Page actions" tabIndex={-1}
      className="opened-page-owner-menu" data-opened-page-owner-menu="" onKeyDown={event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); }
      }}>
      {actions.map(action => <button key={action.id} type="button" role="menuitem"
        disabled={action.disabled} onClick={() => {
          if (action.disabled) return;
          flushSync(close);
          trigger.current?.focus({ preventScroll: true });
          void action.onAction();
        }}>{action.label}</button>)}
    </div>}
  </div>;
}
