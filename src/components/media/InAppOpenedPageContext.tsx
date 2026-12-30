import { createContext, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { MediaInteractionTarget } from '../../features/media-interactions/useMediaInteractions';

export type OpenedPageHandle = { attachmentId: string; page: number; onExit: () => void };
export type OpenedPageController = {
  audience?: 'public' | 'private';
  renderActions?: (target: MediaInteractionTarget, current: number, total: number) => ReactNode;
  ownership?: { ready: boolean; owner: boolean };
  generation: number;
  report: (owner: object, handle: OpenedPageHandle) => void;
  release: (owner: object) => void;
  close: () => void;
  target: (attachmentId: string, page: number) => MediaInteractionTarget;
  comments?: { open: boolean; width: number; show: () => void; toggle: () => void; close: () => void;
    render: (target: MediaInteractionTarget) => ReactNode; count: (target: MediaInteractionTarget) => number | null };
};
export const InAppOpenedPageContext = createContext<OpenedPageController | null>(null);

/** Renderer identity stays local; one project owns history across file boundaries. */
export function useInAppOpenedPage(title: string | undefined, attachmentId: string, page: number, onExit: () => void) {
  const controller = useContext(InAppOpenedPageContext);
  const owner = useRef({});
  const exit = useRef(onExit); exit.current = onExit;
  const generation = controller?.generation;
  const seen = useRef(generation);
  const closing = seen.current !== generation;
  useEffect(() => {
    if (!closing) return;
    seen.current = generation;
    if (title !== undefined) exit.current();
  }, [closing, generation, title]);
  useEffect(() => {
    if (closing || title === undefined || page < 1 || !controller) return;
    const token = owner.current;
    controller.report(token, { attachmentId, page, onExit: () => exit.current() });
    return () => controller.release(token);
  }, [controller, title, attachmentId, page, closing]);
  const target = controller?.target(attachmentId, page);
  return {
    close: controller?.close ?? onExit,
    target,
    commentsPanel: title !== undefined && controller?.comments?.open && target ? controller.comments.render(target) : undefined,
    closeComments: controller?.comments?.close,
    commentsWidth: controller?.comments?.width,
    renderActions: controller?.renderActions && target
      ? (current: number, total: number) => controller.renderActions?.(target, current, total) : undefined,
  };
}
