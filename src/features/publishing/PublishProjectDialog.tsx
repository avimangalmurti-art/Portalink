import React, { useEffect, useRef, useState } from 'react';
import { AlertCircleIcon, InfoIcon } from 'lucide-react';
import { ProjectFormDialog, ProjectFormScreen, ProjectDiscardConfirmation } from '../../components/publishing/ProjectFormDialog';
import { Button } from '../../components/ui/Button';
import { ErrorState, LoadingState } from '../../components/ui/StateViews';
import { usePublishProject } from './usePublishProject';
import { usePresentation } from '../../presentation/usePresentation';
import { UnifiedPublishFlow } from './UnifiedPublishFlow';
import { MobilePortalField } from './MobilePortalField';
import type { ProjectDraft, PublishResult } from '../../types/publishing';
import type { SetupDraft } from './setupDraft';

/**
 * Creating a project inside a category the signed-in account owns.
 *
 * Presentation only: the draft, validation, media rules, and publish request
 * all live in `usePublishProject`. Ownership is enforced by the caller and
 * re-checked by the service — hiding this dialog is UX, not authorization.
 */
type PublishProjectDialogProps = {
  initialMetadata?: {title:string;summary:string;cardSummary?:string;sourceSetup?:SetupDraft};
  resumeDraft?: ProjectDraft;
  firstProject?: { madeIn?: string };
  deferPortalSelection?: boolean;
  recoveryDraft?: ProjectDraft;
  recoveryTitle?: string;
  recoveryCommitted?: boolean;
  recoveryError?: string;
  onResumeDraft?: (draft: ProjectDraft) => void;
  isOpen: boolean;
  profileId: string | null;
  categoryId: string | null;
  categoryLabel: string;
  onClose: () => void;
  onPublished: (result: PublishResult, title: string) => void;
};
export function PublishProjectDialog({
  initialMetadata,
  resumeDraft,
  isOpen,
  firstProject,
  deferPortalSelection,
  recoveryDraft,
  recoveryTitle,
  recoveryCommitted,
  recoveryError,
  onResumeDraft,
  profileId,
  categoryId,
  categoryLabel,
  onClose,
  onPublished
}: PublishProjectDialogProps) {
  const isMobile = usePresentation() === 'mobile';
  const portalSession = useRef({ profileId, enabled: false });
  if (!isOpen || portalSession.current.profileId !== profileId) portalSession.current = { profileId, enabled: false };
  if (isOpen && (deferPortalSelection ?? isMobile)) portalSession.current.enabled = true;
  const choosesPortal = portalSession.current.enabled;
  const [selectedPortalLabel, setSelectedPortalLabel] = useState(categoryLabel);
  const onboarding = Boolean(initialMetadata);
  const PublishFrame = isMobile ? ProjectFormScreen : ProjectFormDialog;
  const publishFlow = usePublishProject(profileId, categoryId, isOpen, selectedPortalLabel, isMobile, false, firstProject?.madeIn, { persist: true, resume: resumeDraft, initialMetadata, awaitProfile: isMobile, deferPortalSelection: choosesPortal });
  const isReviewing = publishFlow.hasCommittedProject || publishFlow.step === 'preview';
  const isMobileFiles = isMobile && !isReviewing && publishFlow.unifiedStage === 'files';
  const mobileTitle = isReviewing ? 'Review project' : 'New project';
  const errorRef = useRef<HTMLDivElement>(null);
  const uploadErrorRef = useRef<HTMLDivElement>(null);
  const announcedProjectRef = useRef<string | null>(null);
  const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const closeFlight = useRef(false);
  const {
    step,
    state,
    media
  } = publishFlow;
  const isPublishing = state === 'publishing';
  const removingLocalCopy = Boolean(resumeDraft) && Boolean(publishFlow.draftError) && !publishFlow.draft;
  const isRecovering = isClosing || isPublishing || publishFlow.isSavingDraft || publishFlow.isDiscarding || publishFlow.isChangingPortal || publishFlow.upload.isBusy || publishFlow.upload.isCleaningUp || media.state === 'selecting';
  useEffect(() => {
    if (!choosesPortal || !publishFlow.categoryId || publishFlow.categoryId === categoryId) setSelectedPortalLabel(categoryLabel);
  }, [isOpen, profileId, categoryId, resumeDraft?.id, categoryLabel, choosesPortal, publishFlow.categoryId]);
  useEffect(() => {
    if (!isOpen) {
      setIsConfirmingDiscard(false);
      announcedProjectRef.current = null;
    }
  }, [isOpen]);

  // A refused upload takes focus, because it needs a decision: retry the same
  // files, or go back and change them.
  useEffect(() => {
    if (publishFlow.upload.failure) {
      uploadErrorRef.current?.focus();
    }
  }, [publishFlow.upload.failure]);
  useEffect(() => {
    if (!isMobile && !onboarding && isOpen && step === 'metadata' && publishFlow.draft) {
      const frame = requestAnimationFrame(() => document.getElementById('publish-add-files')?.focus());
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [isMobile, onboarding, isOpen, step, publishFlow.draft]);
  useEffect(() => {
    // Only a confirmed project result completes the flow. A finished transfer,
    // cancelled upload, or failed publication must leave the form available.
    const result = publishFlow.result;
    if (!isOpen || step !== 'done' || !result?.projectId || announcedProjectRef.current === result.projectId) return;
    announcedProjectRef.current = result.projectId;
    onPublished(result, publishFlow.metadata.title.trim());
  }, [isOpen, step, publishFlow.result, publishFlow.metadata.title, onPublished]);
  useEffect(() => {
    if (state === 'failed') {
      errorRef.current?.focus();
    }
  }, [state]);
  // A failed validation pass moves focus to the first field that needs
  // attention, so the reason is read rather than merely displayed.
  useEffect(() => {
    if (isMobile || onboarding || !publishFlow.invalidField) {
      return;
    }
    const field = document.getElementById(`publish-${publishFlow.invalidField === 'summary' ? 'summary' : publishFlow.invalidField}`);
    if (field instanceof HTMLElement) {
      field.focus();
    }
  }, [isMobile, onboarding, publishFlow.invalidField]);
  // Reviewing with no files chosen sends focus to the picker, so the objection
  // is acted on rather than only read.
  useEffect(() => {
    if (isMobile || onboarding || !publishFlow.isMediaMissing) {
      return;
    }
    document.getElementById('publish-add-files')?.focus();
  }, [isMobile, onboarding, publishFlow.isMediaMissing]);
  if (!isOpen || step === 'done') {
    return null;
  }
  async function requestClose() {
    if (isRecovering || closeFlight.current) {
      return;
    }
    // Bytes are moving. Closing here would abandon an upload silently, so the
    // creator is told to cancel it first rather than losing track of it.
    if (publishFlow.hasUploadInFlight) {
      uploadErrorRef.current?.focus();
      return;
    }
    if (publishFlow.isDirty || publishFlow.hasCommittedProject) {
      closeFlight.current = true;
      setIsClosing(true);
      try { await publishFlow.saveLocalDraft(); if (publishFlow.isOpeningCurrent?.() !== false) onClose(); }
      catch { /* The flow shows its storage error and retains the open work. */ }
      finally { closeFlight.current = false; setIsClosing(false); }
      return;
    }
    if (step !== 'done' && !await publishFlow.discard()) { setIsConfirmingDiscard(true); return; }
    if (publishFlow.isOpeningCurrent?.() !== false) onClose();
  }
  const { metadata } = publishFlow;
  async function resumeSavedDraft() {
    if (isRecovering || closeFlight.current || !recoveryDraft || !onResumeDraft) return;
    closeFlight.current = true;
    setIsClosing(true);
    try {
      if (publishFlow.isDirty) await publishFlow.saveLocalDraft();
      if (publishFlow.isOpeningCurrent?.() !== false) onResumeDraft(recoveryDraft);
    } catch { /* The current workspace retains its files and exposes the save error. */ }
    finally { closeFlight.current = false; setIsClosing(false); }
  }
  const notices = <>
              {choosesPortal && isMobileFiles && recoveryDraft && recoveryDraft.id !== publishFlow.draft?.id && onResumeDraft && <div className="mobile-upload-recovery" role="group" aria-label="Saved project">
                <span>{recoveryTitle || 'Saved project'}</span><Button variant="secondary" size="sm" disabled={isRecovering} onClick={() => void resumeSavedDraft()}>{recoveryCommitted ? 'Finish published project' : 'Continue saved project'}</Button>
              </div>}
              {choosesPortal && isMobileFiles && recoveryError && <p role="alert" className="unified-upload-error">{recoveryError}</p>}
              {publishFlow.isDirty && (!isMobileFiles || publishFlow.localDraftStatus === 'error') && <div className="mobile-draft-status" data-upload-draft-status="" data-presentation={isMobile ? 'mobile' : 'web'}>
                <span role="status" aria-live="polite">{publishFlow.localDraftStatus === 'error' ? 'Not saved on this device' : publishFlow.localDraftStatus === 'saved' ? 'Saved on this device' : 'Saving on this device…'}</span>
                {publishFlow.localDraftStatus === 'error' && <button type="button" disabled={isRecovering} onClick={()=>void publishFlow.saveLocalDraft().catch(()=>undefined)}>Retry save</button>}
                {!isMobileFiles && !publishFlow.hasCommittedProject && <button type="button" disabled={isRecovering} onClick={()=>setIsConfirmingDiscard(true)}>Discard draft</button>}
              </div>}
              {/* The transfer itself was refused. Retrying re-sends the same
               files; nothing the creator chose has been reset. Deliberately
               separate from a publish failure, because the recovery differs. */}
              {publishFlow.upload.failure && <div ref={uploadErrorRef} tabIndex={-1} role="alert" className="flex items-start gap-2 rounded-[10px] border border-[var(--status-danger)] px-3 py-2.5 text-[13px] leading-relaxed focus:outline-none">
                  <AlertCircleIcon className="mt-[2px] h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    {publishFlow.upload.failure.message}
                    {' Your details, files, order, and cover are exactly as you left them, and nothing has been published.'}
                    <button type="button" onClick={() => void publishFlow.retryUpload()} disabled={isRecovering} className="ml-1.5 font-semibold text-[var(--accent-text)] underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50">Retry upload</button>
                    <button type="button" onClick={() => {
                publishFlow.upload.dismissFailure();
              }} disabled={isRecovering} className="ml-2.5 font-semibold text-[var(--accent-text)] underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50">Dismiss</button>
                  </span>
                </div>}

              {/* Publication was refused. When the files are already stored this
               retries the publication ONLY — it never uploads twice. */}
              {publishFlow.publish.status === 'error' && !publishFlow.upload.failure && <div ref={errorRef} tabIndex={-1} role="alert" className="flex items-start gap-2 rounded-[10px] border border-[var(--status-danger)] px-3 py-2.5 text-[13px] leading-relaxed focus:outline-none">
                  <AlertCircleIcon className="mt-[2px] h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    {publishFlow.publish.error}
                    {publishFlow.hasCommittedProject ? ' Your project is published. Try again to finish saving its details.' : publishFlow.canRetryPublishOnly ? ' Your files are already stored, so trying again publishes the project without uploading them a second time.' : ' Your draft, details, and selected files are still here.'}
                    <button type="button" onClick={publishFlow.retryPublish} disabled={isRecovering} className="ml-1.5 font-semibold text-[var(--accent-text)] underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50">Try again</button>
                  </span>
                </div>}

  </>;
  const headerAction = isMobileFiles && publishFlow.isOwner && !publishFlow.draftError && !publishFlow.restoringDraft && (publishFlow.draft || firstProject)
    ? <Button type="submit" form="mobile-upload-files-form" variant={isRecovering || !media.isComplete ? 'secondary' : 'primary'} size="sm" disabled={isRecovering || !media.isComplete}>Next</Button> : undefined;
  return <PublishFrame fullScreen mobileFlow={isMobile || onboarding} onboarding={onboarding} headerAction={headerAction} onBack={isMobile && !isReviewing && publishFlow.unifiedStage === 'details' && !publishFlow.hasCommittedProject && publishFlow.upload.phase !== 'uploaded' ? () => { if (isRecovering) return; publishFlow.upload.dismissFailure(); publishFlow.publish.reset(); publishFlow.dismissSaveDraftError(); publishFlow.setUnifiedStage('roles'); } : undefined} title={isMobile || onboarding ? mobileTitle : firstProject?.madeIn ? `Add work from ${(metadata.creationDetails?.madeIn || firstProject.madeIn).slice(0, 4)}` : "New project"} titleId="publish-dialog-title" description={onboarding || (isMobile && firstProject) ? undefined : <>Adding to {categoryLabel}</>} onClose={requestClose} closeDisabled={isRecovering || publishFlow.hasUploadInFlight} confirmation={isConfirmingDiscard ? <ProjectDiscardConfirmation title={removingLocalCopy ? 'Remove saved copy?' : publishFlow.hasDiscardedDraft ? 'Finish removing this draft?' : 'Discard this draft?'} description={removingLocalCopy ? 'This removes the saved files and details from this device. Published work and uploaded files remain in your account.' : publishFlow.hasDiscardedDraft ? 'The draft was removed from your account. Try again to clear its saved copy on this device.' : 'Your details and selected files will be lost.'} confirmLabel={removingLocalCopy ? 'Remove saved copy' : undefined} error={publishFlow.discardError} busy={publishFlow.isDiscarding} keepLabel={publishFlow.hasDiscardedDraft ? 'Close' : undefined} onKeep={() => {
    if (publishFlow.hasDiscardedDraft) { onClose(); return; }
    publishFlow.dismissDiscardError();
    setIsConfirmingDiscard(false);
  }} onDiscard={async () => {
    if (!await (removingLocalCopy ? publishFlow.removeLocalDraft() : publishFlow.discard())) return;
    setIsConfirmingDiscard(false);
    if (publishFlow.isOpeningCurrent?.() !== false) onClose();
  }} /> : null}>
          {!publishFlow.isOwner ? <div className="project-form-content scrollbar-slim">
              <ErrorState description="Only the owner of this profile can publish work here." />
            </div> : publishFlow.draftError ? <div className="project-form-content scrollbar-slim">
              <ErrorState description={publishFlow.draftError} onRetry={publishFlow.retryStartDraft} />
              {removingLocalCopy && <Button type="button" variant="secondary" size="lg" onClick={()=>setIsConfirmingDiscard(true)}>Remove saved copy</Button>}
            </div> : (!publishFlow.draft && !firstProject) || publishFlow.restoringDraft ? <div className="project-form-content scrollbar-slim">
              <LoadingState label="Starting a draft" />
            </div> : <UnifiedPublishFlow flow={publishFlow} categoryLabel={choosesPortal ? selectedPortalLabel : categoryLabel} notices={notices} closing={isClosing}
              portalField={choosesPortal && profileId ? <MobilePortalField profileId={profileId} value={publishFlow.categoryId ?? null} disabled={Boolean(isRecovering || !publishFlow.canChoosePortal)} onChange={publishFlow.setPortal} onLabelChange={setSelectedPortalLabel} /> : undefined} />}

          {/* Keep the prototype warning truthful without showing it in a
           configured deployment where projects and files are persisted. */}
          {publishFlow.media.capability && !publishFlow.media.capability.isAvailable && <p className="mt-6 flex items-start gap-2 border-t border-[var(--hairline)] pt-4 text-[12px] leading-relaxed text-[var(--text-secondary)]">
              <InfoIcon className="mt-[2px] h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Prototype publishing. {publishFlow.media.capability.reason} Published work is cleared on reload.
            </p>}
    </PublishFrame>;
}
