/** Confirmed block changes refresh account-scoped readers without vendor imports. */
export const PROFILE_BLOCK_CHANGED_EVENT = 'portalink:profile-block-changed';

export type ProfileBlockChange = {
  viewerProfileId: string;
  targetProfileId: string;
  blocked: boolean;
};

export function notifyProfileBlockChanged(detail: ProfileBlockChange): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PROFILE_BLOCK_CHANGED_EVENT, { detail }));
}
