import { useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { UNSAFE_NavigationContext, useLocation } from 'react-router-dom';
import { ImmediateNavigationContext } from '../../presentation/motion/navigationContext';
import { OpenedProjectPageHistoryController, type OpenedProjectPageHistoryOptions, type OpenedProjectPageTarget } from './openedProjectPageHistory';

/** One explicitly scoped project owner spans image and PDF renderer changes. */
export function useOpenedProjectPageHistory(options: OpenedProjectPageHistoryOptions): {
  open: (target: OpenedProjectPageTarget) => void; replace: (target: OpenedProjectPageTarget, preserveComment?: boolean) => void; close: () => void;
} {
  const immediate = useContext(ImmediateNavigationContext);
  const routing = useContext(UNSAFE_NavigationContext);
  const location = useLocation();
  const controller = useRef<OpenedProjectPageHistoryController | null>(null);
  const latest = useRef(options); latest.current = options;
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const current = controller.current ??= new OpenedProjectPageHistoryController(window);
    current.attach();
    return () => current.detach();
  }, []);
  useLayoutEffect(() => {
    controller.current?.update({ ...options, state: location.state, navigator: immediate ?? routing?.navigator ?? null,
      onRequestOpen: target => latest.current.onRequestOpen(target), onRequestClose: () => latest.current.onRequestClose() });
  });
  return useMemo(() => ({ open: (target: OpenedProjectPageTarget) => controller.current?.open(target),
    replace: (target: OpenedProjectPageTarget, preserveComment = false) => controller.current?.replace(target, true, preserveComment), close: () => controller.current?.close() }), []);
}
