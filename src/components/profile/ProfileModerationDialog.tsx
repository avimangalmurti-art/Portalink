import React, { useId } from 'react';
import { ConfirmationDialog } from '../ui/ConfirmationDialog';
import type { useProfileModeration } from '../../features/profile/useProfileModeration';

export function ProfileModerationDialog({ name, moderation }: {
  name: string;
  moderation: ReturnType<typeof useProfileModeration>;
}) {
  const reasonId = useId();
  if (!moderation.dialog) return null;
  const report = moderation.dialog === 'report';
  const blocked = moderation.blocked === true;
  const success = moderation.success;
  return <ConfirmationDialog
    title={report ? `Report ${name}` : success || `${blocked ? 'Unblock' : 'Block'} ${name}?`}
    description={report ? success ? <p>Your report has been received. Blocking this person is a separate action.</p> : <>
      <label htmlFor={reasonId} className="block text-[14px] font-semibold">What happened?</label>
      <textarea id={reasonId} data-ui-shape="composer" rows={5} maxLength={500} value={moderation.reason}
        disabled={moderation.pending !== null} onChange={event => moderation.setReason(event.target.value)}
        aria-describedby={`${reasonId}-limit`} placeholder="Describe the problem"
        className="text-control-shell mt-2 w-full resize-y rounded-[9px] p-3 text-[16px]" />
      <p id={`${reasonId}-limit`} className="mt-2 text-[12px] text-[var(--text-secondary)]">{moderation.reason.length}/500</p>
    </> : success ? <p>{blocked ? 'This user is blocked. You can manage blocked people in Messages.' : 'This user is unblocked. Your message privacy settings still apply.'}</p> : <>
      <p>{blocked
        ? 'Their work can appear again. Your message privacy settings will determine whether they can contact you.'
        : 'They will not be able to start or continue conversations with you. Their profile and projects will be hidden from your signed-in platform views. You can unblock them later from Blocked people.'}</p>
      {moderation.loadingBlock && <p className="mt-3" role="status">Checking block status…</p>}
      {moderation.loadError && <div className="mt-3"><p role="alert">{moderation.loadError}</p>
        <button type="button" className="mt-1 min-h-11 underline" onClick={moderation.retryBlockState}>Try again</button>
      </div>}
    </>}
    confirmLabel={report ? 'Send report' : blocked ? 'Unblock' : 'Block'}
    pendingLabel={report ? 'Sending…' : blocked ? 'Unblocking…' : 'Blocking…'}
    cancelLabel={success ? 'Done' : 'Cancel'}
    successLabel={success ?? undefined}
    variant={report || !blocked ? 'destructive' : 'standard'}
    pending={moderation.pending !== null}
    confirmDisabled={report ? !moderation.reason.trim() || moderation.reason.length > 500
      : moderation.loadingBlock || moderation.blocked === null || Boolean(moderation.loadError)}
    error={moderation.error}
    onCancel={moderation.close}
    onConfirm={report ? moderation.submitReport : moderation.confirmBlock}
  />;
}
