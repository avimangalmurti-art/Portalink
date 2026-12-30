import React from 'react';
import { MobileProjectDescriptionSheet } from '../../components/media/MobileProjectDescriptionSheet';
import { useProfileBioEditor } from './useProfileBioEditor';
import { usePresentation } from '../../presentation/usePresentation';

export function ProfileBioSheet({ profileId, bio, canEdit, profileStats, showDesktopTitle = false, contentLabel, onClose }: {
  profileId: string; bio?: string; canEdit: boolean; profileStats?: React.ReactNode; showDesktopTitle?: boolean; contentLabel?: string; onClose: () => void;
}) {
  const editor = useProfileBioEditor(profileId, canEdit);
  const isMobile = usePresentation() === 'mobile';
  return <MobileProjectDescriptionSheet projectId={profileId} description={editor.savedValue ?? bio} contentLabel={contentLabel ?? (isMobile ? 'About' : 'Bio')}
    readingHeader={!isMobile && showDesktopTitle ? undefined : profileStats ?? null}
    desktopSidePanel={!isMobile} fullScreenEditor={isMobile} directEditAction={isMobile} emptyMessage={isMobile ? 'No profile details yet.' : 'No bio yet.'} textEditor={canEdit ? editor : undefined} onClose={onClose} />;
}
