import React, { useLayoutEffect, useRef, useState } from 'react';
import { XIcon } from 'lucide-react';
import type { Profile } from '../../types/domain';
import { getTypefaceStack } from '../../data/typefaces';
import { useModalFocus } from '../../hooks/useModalFocus';
import { useDialogViewport } from '../../hooks/useDialogViewport';
import { usePresentation } from '../../presentation/usePresentation';
import { ScreenBack } from '../../presentation/mobile/MobileBackNavigation';
import { ModalPortal } from '../ui/ModalPortal';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { EmptyState } from '../ui/StateViews';
import { ProjectIndexList } from './ProjectIndexList';
import { MobilePortalProjectToolbar, type MobileProjectSort } from './MobilePortalProjectToolbar';
import { sortPortalProjects, type PortalProjectBrowsing } from './portalProjectBrowsing';
import { PortalChildren } from './PortalChildren';
import { portalChildren } from '../../features/profile/portalHierarchy';
import { useSavedPortalOrder } from '../../features/profile/useSavedPortalOrder';
import './portal-project-popup.css';
import './mobile-profile-popup.css';
import { projectBelongsToPortal } from '../../features/projects/projectPortals';

type PortalProjectPopupProps = {
  /** Canonical projects have already been filtered for the viewer's access. */
  profile: Profile;
  categoryId: string;
  onClose: () => void;
  onBack?: () => void;
  onSelect: (categoryId: string, projectId: string) => void;
  onOpenChild?: (id: string) => void;
  backLabel?: string;
  browsing?: PortalProjectBrowsing;
  /** Public Portal choosers opt their WEB popup into the existing browse tools. */
  desktopBrowsing?: boolean;
  /** URL-driven popups navigate on selection instead of separately dismissing. */
  closeOnSelect?: boolean;
  showTextTooltips?: boolean;
};

/** A portal's existing navigation list, floating over the screen that opened it. */
export function PortalProjectPopup({ profile, categoryId, onClose, onBack = onClose, onSelect, onOpenChild, backLabel = 'Back to profile', browsing, desktopBrowsing = false,
  closeOnSelect = true, showTextTooltips = true }: PortalProjectPopupProps) {
  const presentation = usePresentation();
  const [localLayout, setLocalLayout] = useState<'list' | 'grid'>('list');
  const [localSort, setLocalSort] = useState<MobileProjectSort>('recent');
  const { layout, sort, onLayout, onSort } = browsing ?? { layout: localLayout, sort: localSort, onLayout: setLocalLayout, onSort: setLocalSort };
  const ref = useRef<HTMLElement>(null);
  const viewportRef = useDialogViewport(presentation === 'mobile');
  const scrollRef = useRef<HTMLElement>(null);
  const previousCategory = useRef(categoryId);
  useModalFocus(true, ref, onClose, true);
  useLayoutEffect(() => {
    if (previousCategory.current === categoryId) return;
    previousCategory.current = categoryId;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    ref.current?.focus({ preventScroll: true });
  }, [categoryId]);
  const category = profile.categories.find(item => item.id === categoryId);
  const projects = profile.projects.filter(item => projectBelongsToPortal(item, categoryId));
  const hasChildren = onOpenChild && portalChildren(profile.categories, categoryId).length > 0;
  const webBrowsing = presentation === 'web' && desktopBrowsing;
  const browsingSort = presentation === 'mobile' || webBrowsing ? sort : 'saved';
  const savedOrder = useSavedPortalOrder(profile.id, category?.id, browsingSort === 'saved');
  const loadingOrder = Boolean(browsing && projects.length && savedOrder === null);
  const visibleProjects = sortPortalProjects(projects, browsingSort, savedOrder ?? undefined);
  if (!category) return null;

  return <ModalPortal>
    <div ref={viewportRef} data-presentation={presentation} className="shared-portal-popup-layer portal-project-popup-layer" onClick={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <ScreenBack action={onBack}>{null}</ScreenBack>
      <section data-ui-surface="popup" data-mobile-profile-popup={presentation === 'mobile' ? '' : undefined} data-web-portal-browsing={webBrowsing ? '' : undefined} data-portal-link-entry={!closeOnSelect ? '' : undefined}
        data-web-launch-ready={webBrowsing && !closeOnSelect && !loadingOrder ? 'portal' : undefined}
        ref={ref} className="shared-portal-popup ps-panel" role="dialog" aria-modal="true" aria-label={category.label} tabIndex={-1}>
        {presentation === 'mobile' && <button type="button" data-ui-control="icon" data-control-size="md" data-control-variant="secondary" className="mobile-profile-popup-close" aria-label="Close portal" onClick={onClose}><InterfaceIcon icon={XIcon} size="lg" weight="semibold" /></button>}
        <MobilePortalProjectToolbar category={category} onBack={onBack} backLabel={backLabel} sharedReadOnly showTextTooltips={showTextTooltips} browsingControls={presentation === 'mobile' || webBrowsing} animateTitleOnWeb={webBrowsing}
          layout={layout} onLayout={onLayout} sort={sort} onSort={onSort} />
        <nav ref={scrollRef} data-project-index-list="" className="min-h-0 flex-1 overflow-y-auto" aria-label={`${category.label} projects`}>
          {onOpenChild && <PortalChildren categories={profile.categories} parent={category} onSelect={onOpenChild} showTextTooltips={presentation === 'mobile' || showTextTooltips} />}
          {(presentation === 'mobile' || webBrowsing) && !projects.length && !hasChildren && <EmptyState title={`No projects in ${category.label}`} description="No work has been published in this portal." />}
          {loadingOrder ? <div role="status" aria-label="Loading saved order" className="flex min-h-20 items-center justify-center">
            <span className="premium-media-loading-mark" aria-hidden="true" />
          </div> : <ProjectIndexList profileId={profile.id} projects={visibleProjects} mobileLayout={layout} readOnlyBrowsing={webBrowsing} showTextTooltips={showTextTooltips}
            typefaceStacks={Object.fromEntries(projects.map(item => [item.id, getTypefaceStack(item.design?.typefaceId ?? 'default')]))}
            typefaceIds={{}} hiddenIds={[]} pinnedIds={projects.filter(item => item.categoryId === categoryId && item.isPinned).map(item => item.id)}
            activeProjectId={null} isOwner={false} sharedReadOnly onReorder={() => undefined}
            onToggleHidden={() => undefined} onTogglePinned={() => undefined} onSelect={id => {
              if (!projects.some(item => item.id === id)) return;
              if (closeOnSelect) onClose();
              onSelect(categoryId, id);
            }} />}
        </nav>
      </section>
    </div>
  </ModalPortal>;
}
