import { motionSeconds } from '../../presentation/motion/motion';
import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { AlertTriangleIcon, Loader2Icon, XIcon } from 'lucide-react';
import { AuthField } from '../../components/auth/AuthField';
import { Button } from '../../components/ui/Button';
import { InterfaceIcon } from '../../components/ui/InterfaceIcon';
import { InteractionSafePresence } from '../../components/ui/InteractionSafePresence';
import { ModalPortal } from '../../components/ui/ModalPortal';
import { useAuth } from '../../contexts/AuthContext';
import { useModalFocus } from '../../hooks/useModalFocus';
import { useAccountDeletion } from './useAccountDeletion';

export function DeleteAccountDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const auth = useAuth();
  const sheetRef = useRef<HTMLElement>(null);
  const keepAccountRef = useRef<HTMLButtonElement>(null);
  const [finalConfirmation, setFinalConfirmation] = useState<{ accountId: string; email: string } | null>(null);
  const finalConfirmationRef = useRef(finalConfirmation);
  const submittingRef = useRef(false);
  const shouldReduceMotion = useReducedMotion();
  const deletion = useAccountDeletion({ accountEmail: auth.user?.email ?? null, accountId: auth.user?.id ?? null });
  const canConfirm = deletion.canSubmit && !deletion.isCheckingCapability && !deletion.capabilityError && !deletion.fieldError;
  const showFinalConfirmation = Boolean(isOpen && canConfirm && !deletion.result && finalConfirmation &&
    finalConfirmation.accountId === auth.user?.id && finalConfirmation.email === auth.user?.email);
  finalConfirmationRef.current = showFinalConfirmation ? finalConfirmation : null;
  const completeAccountDeletion = auth.completeAccountDeletion;
  const refreshDeletionStatus = deletion.refreshStatus;
  useEffect(() => {
    if (isOpen && auth.user?.id) void refreshDeletionStatus();
  }, [isOpen, auth.user?.id, refreshDeletionStatus]);
  useEffect(() => {
    if (deletion.result?.isDeleted) completeAccountDeletion();
  }, [deletion.result?.isDeleted, completeAccountDeletion]);
  useEffect(() => {
    if (!isOpen || !canConfirm || deletion.result) setFinalConfirmation(null);
  }, [isOpen, canConfirm, deletion.result]);
  useEffect(() => {
    if (showFinalConfirmation) keepAccountRef.current?.focus({ preventScroll: true });
  }, [showFinalConfirmation]);
  useEffect(() => {
    if (!deletion.isDeleting) submittingRef.current = false;
  }, [deletion.isDeleting]);

  function close() {
    if (deletion.isDeleting || submittingRef.current) return;
    finalConfirmationRef.current = null;
    setFinalConfirmation(null);
    deletion.reset();
    onClose();
  }
  function requestFinalConfirmation() {
    if (!isOpen || !canConfirm || deletion.isDeleting || submittingRef.current || !auth.user?.id || !auth.user.email) return;
    setFinalConfirmation({ accountId: auth.user.id, email: auth.user.email });
  }
  function confirmDeletion(event: React.MouseEvent<HTMLButtonElement>) {
    // A double-click that opened this stage cannot also accept its decision.
    if (event.detail > 1 || !finalConfirmation || finalConfirmationRef.current !== finalConfirmation ||
      !canConfirm || deletion.isDeleting || submittingRef.current) return;
    submittingRef.current = true;
    if (!deletion.submit()) submittingRef.current = false;
  }
  useModalFocus(isOpen, sheetRef, close);

  return <ModalPortal><InteractionSafePresence isPresent={isOpen}>
    {isOpen && <motion.div className="modal-scrim fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: shouldReduceMotion ? 0 : motionSeconds('base') }} onMouseDown={(event) => {
      if (event.target === event.currentTarget) close();
    }}>
      <section ref={sheetRef} tabIndex={-1} data-ui-shape="popup" role="alertdialog" aria-modal="true" aria-labelledby="delete-account-title" aria-describedby="delete-account-description" aria-busy={deletion.isDeleting} onKeyDown={event => {
        if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
      }} className="max-h-[calc(100dvh-2rem)] w-full max-w-[460px] overflow-y-auto rounded-[18px] border border-[var(--hairline-strong)] bg-[var(--surface-raised)] p-5 text-[var(--text-primary)] shadow-[0_24px_60px_rgba(0,0,0,0.32)] focus:outline-none sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="delete-account-title" className="flex items-center gap-2 text-[20px] font-semibold leading-tight">
            <AlertTriangleIcon className="h-5 w-5 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
            {deletion.result?.isDeleted ? 'Account deleted' : deletion.result?.status === 'pending' ? 'Deletion scheduled' : showFinalConfirmation ? 'Permanently delete your account?' : 'Delete account'}
          </h2>
          <Button variant="ghost" size="lg" onClick={close} disabled={deletion.isDeleting} aria-label="Close"><InterfaceIcon icon={XIcon} /></Button>
        </div>
        {deletion.result ? <div className="mt-4 space-y-5">
          <p id="delete-account-description" role="status" className="text-[14px] leading-relaxed text-[var(--text-secondary)]">{deletion.result.message}</p>
          {deletion.result.deleteAfter ? <p className="text-[13px] text-[var(--text-secondary)]">Permanent deletion can start after {new Date(deletion.result.deleteAfter).toLocaleString()}.</p> : null}
          {deletion.result.status === 'pending' ? <Button onClick={() => void deletion.cancel()}>Cancel deletion</Button> : null}
          {deletion.error ? <p role="alert" className="text-[13px] text-[var(--status-danger)]">{deletion.error.message}</p> : null}
          <div className="flex justify-end"><Button size="lg" onClick={close}>Close</Button></div>
        </div> : showFinalConfirmation ? <div className="mt-4 space-y-5">
          <p id="delete-account-description" className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            This is the final confirmation for {auth.user?.email}. Deletion starts immediately and cannot be undone once processing begins. Your profile, projects, and your own uploaded files will be permanently removed. Shared conversations and other participants’ messages and attachments stay available to them.
          </p>
          {deletion.hasFailed && <p role="alert" className="text-[13px] leading-relaxed text-[var(--status-danger)]">{deletion.error?.message}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="danger" size="lg" className="min-w-0" style={{ height: 'auto', minHeight: 44, paddingBlock: 8 }} isLoading={deletion.isDeleting} disabled={!canConfirm} onClick={confirmDeletion}>{deletion.isDeleting ? 'Deleting…' : 'Permanently delete account'}</Button>
            <Button type="button" size="lg" className="min-w-0" style={{ height: 'auto', minHeight: 44, paddingBlock: 8 }} ref={keepAccountRef} onClick={close} disabled={deletion.isDeleting}>Keep account</Button>
          </div>
        </div> : <>
          <p id="delete-account-description" className="mt-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {deletion.capability?.isAvailable && !deletion.isCheckingCapability && !deletion.capabilityError
              ? 'Deletion starts immediately after confirmation and cannot be undone once processing begins. Your profile, projects, and your own uploaded files are removed. Shared conversations and other participants’ messages and attachments stay available to them. Your messages are marked as removed and attributed to Deleted User.'
              : 'Account deletion is currently unavailable. Your account and content remain in place.'}
          </p>
          {deletion.isCheckingCapability ? <p role="status" className="mt-4 flex items-center gap-2 text-[13px] text-[var(--text-secondary)]"><Loader2Icon className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Checking availability…</p>
          : deletion.capabilityError ? <p role="alert" className="mt-4 text-[13px] text-[var(--text-secondary)]">We couldn’t check account deletion. Close this window and try again.</p>
          : deletion.capability?.isAvailable ? <>
            <ul className="mt-4 list-disc space-y-2 pl-5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
              {deletion.capability.removes.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <form className="mt-5 space-y-4" onSubmit={(event) => { event.preventDefault(); requestFinalConfirmation(); }}>
              <AuthField id="delete-account-confirmation" label="Confirm your email address" type="email" value={deletion.confirmation} autoComplete="off" hint={`Type ${auth.user?.email ?? 'your email address'} to confirm.`} error={deletion.fieldError} disabled={deletion.isDeleting} onChange={deletion.setConfirmation} />
              {deletion.hasFailed && deletion.error?.code !== 'confirmation_mismatch' && <p role="alert" className="text-[13px] leading-relaxed text-[var(--status-danger)]">{deletion.error?.message}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Button size="lg" onClick={close} disabled={deletion.isDeleting}>Cancel</Button>
                <Button type="submit" size="lg" disabled={!canConfirm || deletion.isDeleting}>Continue</Button>
              </div>
            </form>
          </> : <div className="mt-4 space-y-5">
            <p role="status" className="text-[13px] leading-relaxed text-[var(--text-secondary)]">{deletion.capability?.reason ?? 'Account deletion is temporarily unavailable. Please try again later.'}</p>
            <div className="flex justify-end"><Button size="lg" onClick={close}>Close</Button></div>
          </div>}
        </>}
      </section>
    </motion.div>}
  </InteractionSafePresence></ModalPortal>;
}
