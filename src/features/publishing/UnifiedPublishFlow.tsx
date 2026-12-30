import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, CheckIcon, FileIcon, LoaderCircleIcon } from 'lucide-react';
import { MediaPicker } from '../../components/publishing/MediaPicker';
import { CoverFilmstrip } from '../../components/publishing/CoverFilmstrip';
import { ProfileField } from '../../components/profile/ProfileField';
import { CardSummaryField } from '../../components/publishing/CardSummaryField';
import { Button } from '../../components/ui/Button';
import { ModalPortal } from '../../components/ui/ModalPortal';
import { UnifiedProjectContent } from '../../components/media/UnifiedProjectContent';
import { ProjectCitationFields } from '../citations/ProjectCitationFields';
import { useDialogViewport } from '../../hooks/useDialogViewport';
import { useModalFocus } from '../../hooks/useModalFocus';
import { usePresentation } from '../../presentation/usePresentation';
import { allowedFileRoles, PROJECT_FILE_ROLE_LABELS, PROJECT_PRESENTATION_MODES, PROJECT_PRESENTATION_TYPES, suggestedPresentationType } from './projectPresentation';
import { formatFileSize } from './mediaRules';
import { TITLE_MAX_LENGTH } from './validation';
import { preparedPreviewAttachments } from './unifiedUploadPreview';
import type { usePublishProject } from './usePublishProject';
import type { PreparedMedia } from '../../types/publishing';
import type { ProjectFileRole, ProjectPresentationMode, ProjectPresentationPlan, ProjectPresentationType } from '../../types/projectPresentation';
import './unified-publish-flow.css';

type Flow = ReturnType<typeof usePublishProject>;
type UploadStage = 'files' | 'type' | 'roles' | 'details' | 'review';
const STAGES: ReadonlyArray<{ id: UploadStage; label: string }> = [
  { id: 'files', label: 'Files' }, { id: 'type', label: 'Project type' },
  { id: 'roles', label: 'File roles' }, { id: 'details', label: 'Details & cover' }, { id: 'review', label: 'Preview' },
];
const HEADINGS: Record<UploadStage, string> = {
  files: 'Add project files', type: 'How should visitors experience this project?',
  roles: 'Give each file a role', details: 'Describe the project', review: 'Review as a visitor',
};

function usePreviewAttachments(items: PreparedMedia[], plan: ProjectPresentationPlan | null) {
  const [originals, setOriginals] = useState<Record<string, string>>({});
  useEffect(() => {
    const urls = Object.fromEntries(items.filter(item => !item.previewUrl).map(item => [item.id, URL.createObjectURL(item.file)]));
    setOriginals(urls);
    return () => Object.values(urls).forEach(url => URL.revokeObjectURL(url));
  }, [items]);
  return useMemo(() => preparedPreviewAttachments(items, plan, originals), [items, plan, originals]);
}

export function UnifiedPublishFlow({ flow, categoryLabel, notices, portalField, closing = false }: {
  flow: Flow; categoryLabel: string; notices: React.ReactNode; portalField?: React.ReactNode; closing?: boolean;
}) {
  const presentation = usePresentation();
  const mobile = presentation === 'mobile';
  const stage: UploadStage = flow.hasCommittedProject || flow.step === 'preview' ? 'review' : flow.unifiedStage;
  const index = STAGES.findIndex(item => item.id === stage);
  const mobileFiles = mobile && stage === 'files';
  const mobileDetails = mobile && stage === 'details';
  const plan = flow.presentation;
  const busy = closing || flow.state === 'publishing' || flow.isSavingDraft || flow.isDiscarding || flow.isChangingPortal || flow.upload.isCleaningUp || flow.upload.isBusy || flow.media.state === 'selecting';
  const filesLocked = flow.hasCommittedProject || flow.upload.phase === 'uploaded';
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const advancing = useRef(false);
  const attachments = usePreviewAttachments(flow.media.items, plan);
  const suggestion = suggestedPresentationType(flow.media.items);
  const issues = flow.presentationIssues;
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
    const target = mobileFiles ? document.getElementById('publish-dialog-title') : heading.current;
    target?.focus({ preventScroll: true });
  }, [stage, mobileFiles]);
  useEffect(() => { if (stage === 'details' && flow.invalidField) document.getElementById(`publish-${flow.invalidField}`)?.focus(); }, [stage, flow.invalidField, flow.fieldErrors]);

  const edit = (next: UploadStage) => {
    if (busy || flow.hasCommittedProject || (filesLocked && next !== 'details' && next !== 'review')) return;
    flow.upload.dismissFailure();
    flow.publish.reset();
    flow.dismissSaveDraftError();
    flow.setUnifiedStage(next);
  };
  const ready = stage === 'files' ? flow.media.isComplete : stage === 'type' ? Boolean(plan)
    : stage === 'roles' ? Boolean(plan) && issues.length === 0
    : stage === 'review' ? flow.canPublish : true;
  const advance = async () => {
    if (busy || advancing.current || !ready) return;
    advancing.current = true;
    try {
      if (stage === 'details') await flow.goToPreview();
      else if (stage === 'review') await flow.publish.run();
      else flow.setUnifiedStage(STAGES[index + 1].id);
    } finally { advancing.current = false; }
  };
  const move = (from: number, delta: -1 | 1) => flow.media.reorder(from, from + delta);
  const ordered = plan && ['gallery', 'reader', 'audio-collection', 'case-study'].includes(plan.mode);
  const role = (item: PreparedMedia): ProjectFileRole => item.metadata?.projectRole ?? 'unassigned';
  const label = stage === 'review' ? flow.hasCommittedProject ? 'Finish saving details' : 'Publish project' : stage === 'details' ? 'Preview project' : 'Continue';
  const selectSetting = (mode: ProjectPresentationMode) => flow.setPresentationMode(mode);

  return <form id={mobileFiles ? 'mobile-upload-files-form' : undefined} className="project-form-content unified-publish-flow" data-unified-upload="" data-presentation={presentation} data-mobile-publish={mobile || undefined} data-mobile-upload-stage={mobile ? stage : undefined} data-mobile-upload-compact={mobileFiles || mobileDetails || undefined} onSubmit={event => { event.preventDefault(); void advance(); }} noValidate>
    {!mobileFiles && !mobileDetails && <nav className="unified-upload-progress" aria-label="Upload steps">
      <ol>{STAGES.map((item, itemIndex) => <li key={item.id} aria-current={stage === item.id ? 'step' : undefined}>
        <button type="button" aria-label={`Step ${itemIndex + 1}: ${item.label}`} disabled={busy || itemIndex > index || flow.hasCommittedProject || (filesLocked && itemIndex < 3)} onClick={() => edit(item.id)}>
          <span className="unified-upload-step-mark" aria-hidden="true">{itemIndex < index ? <CheckIcon size={14} /> : itemIndex + 1}</span><span>{item.label}</span>
        </button>
      </li>)}</ol>
      {!mobile && <p className="unified-upload-process-note">One project, with original files preserved.</p>}
    </nav>}
    <div ref={body} className="unified-upload-body scrollbar-slim">
      {!mobileFiles && <header className="unified-upload-heading">{!mobileDetails && <span>Step {index + 1} of {STAGES.length}</span>}<h2 ref={heading} tabIndex={-1}>{mobileDetails ? 'Project details' : HEADINGS[stage]}</h2>
        {!mobileDetails && <p>{stage === 'files' ? 'Bring together the files that make up this project. Choose how they work together next.'
          : stage === 'type' ? 'The file formats help suggest a type. You choose the experience and confirm the file roles.'
          : stage === 'roles' ? 'Confirm the suggested roles or change them. Every file needs a place in the project.'
          : stage === 'details' ? 'Add the project details and choose its catalogue cover separately.'
          : 'Check the combined experience before publishing one project.'}</p>}
      </header>}
      {notices}
      {flow.saveDraftError && <p role="alert" className="unified-upload-error">{flow.saveDraftError} Your files and details are still here.</p>}
      {flow.localDraftError && <p role="alert" className="unified-upload-error">{flow.localDraftError}</p>}
      {flow.portalError && <p role="alert" className="unified-upload-error">{flow.portalError}</p>}

      {stage === 'files' && <MediaPicker compact={mobile} expanded mobileFileManager={mobile} previewFirst={mobile} media={flow.media} upload={flow.upload} disabled={busy || filesLocked} />}

      {stage === 'type' && <fieldset className="unified-upload-types" disabled={busy || filesLocked}>
        <legend className="sr-only">Project type</legend>
        {(Object.keys(PROJECT_PRESENTATION_TYPES) as ProjectPresentationType[]).map(type => <label key={type} className="unified-upload-type" data-selected={plan?.type === type || undefined}>
          <input type="radio" name="project-type" value={type} checked={plan?.type === type} onChange={() => flow.setProjectType(type)} />
          <span><strong>{PROJECT_PRESENTATION_TYPES[type].label}</strong>{suggestion === type && <small>Suggested for these files</small>}<span>{PROJECT_PRESENTATION_TYPES[type].description}</span></span>
        </label>)}
      </fieldset>}

      {stage === 'roles' && plan && <>
        {PROJECT_PRESENTATION_TYPES[plan.type].modes.length > 1 && <label className="unified-upload-field">{plan.type === 'audio' ? 'Audio presentation' : plan.type === 'video' ? 'Video sound' : 'Image presentation'}
          <select value={plan.mode} disabled={busy || filesLocked} onChange={event => selectSetting(event.target.value as ProjectPresentationMode)}>
            {PROJECT_PRESENTATION_TYPES[plan.type].modes.map(mode => <option key={mode} value={mode}>{PROJECT_PRESENTATION_MODES[mode]}</option>)}
          </select>
        </label>}
        <ol className="unified-upload-role-list">{flow.media.items.map((item, itemIndex) => <li key={item.id} className="unified-upload-role-row">
          <div className="unified-upload-file-identity"><FileIcon size={20} aria-hidden="true" /><div><strong>{item.fileName}</strong><span>{item.typeLabel} · {formatFileSize(item.sizeBytes)}{typeof item.metadata?.durationSeconds === 'number' ? ` · ${formatDuration(item.metadata.durationSeconds)}` : ''}</span></div></div>
          <div className="unified-upload-file-controls">
            <label className="unified-upload-field">Role<select aria-label={`Role for ${item.fileName}`} value={role(item)} disabled={busy || filesLocked} onChange={event => flow.setFileRole(item.id, event.target.value as ProjectFileRole)}>
              {allowedFileRoles(item, plan).map(value => <option key={value} value={value}>{PROJECT_FILE_ROLE_LABELS[value]}</option>)}
            </select></label>
            <FileTitleField item={item} disabled={busy || filesLocked} onRename={flow.media.rename} />
            {ordered && <div className="unified-upload-order"><Button size="sm" variant="ghost" disabled={busy || filesLocked || itemIndex === 0} aria-label={`Move ${item.fileName} earlier`} onClick={() => move(itemIndex, -1)}><ArrowUpIcon size={16} aria-hidden="true" /><span className="sr-only">Earlier</span></Button><Button size="sm" variant="ghost" disabled={busy || filesLocked || itemIndex === flow.media.items.length - 1} aria-label={`Move ${item.fileName} later`} onClick={() => move(itemIndex, 1)}><ArrowDownIcon size={16} aria-hidden="true" /><span className="sr-only">Later</span></Button></div>}
          </div>
          {plan.type === 'model' && (role(item) === 'dependency' || role(item) === 'model') && <label className="unified-upload-field">Relative resource path<input aria-label={`Relative resource path for ${item.fileName}`} value={item.metadata?.relativePath ?? item.fileName} disabled={busy || filesLocked} onChange={event => flow.setResourcePath(item.id, event.target.value)} /></label>}
          {role(item) === 'model' && item.metadata?.modelResourceUris && item.metadata.modelResourceUris.length > 0 && <div className="unified-upload-resource-refs"><strong>Required resources</strong><ul>{item.metadata.modelResourceUris.map(uri => <li key={uri}>{uri}</li>)}</ul></div>}
        </li>)}</ol>
        <PresentationSettings flow={flow} plan={plan} disabled={busy || filesLocked} />
        {issues.length > 0 && <div className="unified-upload-error" role="status"><ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul></div>}
        <Button variant="ghost" size="sm" disabled={busy || filesLocked} onClick={() => edit('type')}>Change project type</Button>
      </>}
      {stage === 'roles' && !plan && <Button onClick={() => edit('type')}>Choose a project type</Button>}

      {stage === 'details' && <>
        <section className="project-form-details" aria-label="Project details">
          <ProfileField id="publish-title" label="Title" required value={flow.metadata.title} maxLength={TITLE_MAX_LENGTH} placeholder="Project title" error={flow.fieldErrors.title} disabled={busy || flow.hasCommittedProject} onChange={value => flow.setField('title', value)} />
          <CardSummaryField id="publish-cardSummary" value={flow.metadata.cardSummary} optionalParentheses error={flow.fieldErrors.cardSummary} disabled={busy || flow.hasCommittedProject} onChange={value => flow.setField('cardSummary', value)} />
          <ProfileField id="publish-summary" label="Description" formatting optional optionalParentheses multiline value={flow.metadata.summary} placeholder="Describe the work" error={flow.fieldErrors.summary} disabled={busy || flow.hasCommittedProject} onChange={value => flow.setField('summary', value)} />
          {portalField ?? <label className="unified-upload-field">Portal<input readOnly value={categoryLabel} /></label>}
          <ProjectCitationFields metadata={flow.metadata} disabled={busy || flow.hasCommittedProject} onChange={flow.setCitationFields} fields={mobileDetails ? 'access' : 'all'} accessLabel={mobileDetails ? 'Visibility' : 'Access'} />
          {mobileDetails ? <details className="unified-upload-more-details"><summary>More details</summary>
            <ProjectCitationFields metadata={flow.metadata} disabled={busy || flow.hasCommittedProject} onChange={flow.setCitationFields} fields="date" />
            <ProfileField id="publish-location" label="Location" optional value={flow.location} maxLength={80} placeholder="City or place" disabled={busy || flow.hasCommittedProject} onChange={flow.setLocation} />
          </details> : <ProfileField id="publish-location" label="Location" optional value={flow.location} maxLength={80} placeholder="City or place" disabled={busy || flow.hasCommittedProject} onChange={flow.setLocation} />}
          {!mobile && flow.inferredRelevance.contentGeography && <div className="unified-upload-note"><p>Project relevance: <strong>{flow.inferredRelevance.contentGeography.label}</strong>. Portalink city pages use the city chosen on your profile.</p><Button variant="ghost" size="sm" disabled={busy || flow.hasCommittedProject} onClick={() => flow.setIgnoreInferredLocation(!flow.ignoreInferredLocation)}>{flow.ignoreInferredLocation ? 'Use the place mentioned in the project' : 'This project is not location-specific'}</Button></div>}
        </section>
        <section className="unified-upload-cover" aria-label="Catalogue cover"><h3>Catalogue cover</h3><p>This is the catalogue tile. Choosing a cover does not change file roles, playback or reading order.</p><CoverFilmstrip roleBasedPresentation compact={mobile} media={flow.media} disabled={busy || filesLocked} /></section>
      </>}

      {stage === 'review' && <>
        {portalField && <p className="unified-upload-note" data-upload-review-portal="">Portal: <strong>{categoryLabel}</strong></p>}
        {flow.hasCommittedProject && <p role="status" className="unified-upload-note">Your project is published. Finish saving its details.</p>}
        <div className="unified-upload-review-actions"><Button size="sm" variant="ghost" disabled={busy || filesLocked} onClick={() => edit('roles')}>Edit file roles</Button><Button size="sm" variant="ghost" disabled={busy || flow.hasCommittedProject} onClick={() => edit('details')}>Edit details & cover</Button></div>
        {plan ? <UnifiedProjectContent projectId={flow.draft?.id ?? 'draft-preview'} attachments={attachments} plan={plan} title={flow.metadata.title.trim()} description={flow.metadata.summary} categoryLabel={categoryLabel} preview showMediaInteractions={false} onDocumentPageCountResolved={flow.media.setPageCount} /> : <p>{flow.metadata.title}</p>}
        <p className="unified-upload-note">{flow.media.items.length} original {flow.media.items.length === 1 ? 'file is' : 'files are'} preserved in one project. Visibility: {flow.metadata.accessLevel ?? 'public'}.</p>
      </>}
    </div>
    {!mobileFiles && <footer className="unified-upload-actions">
      {stage === 'type' && !plan && <p role="status">Choose a project type to continue.</p>}
      {stage === 'files' && !flow.media.isComplete && <p role="status">Choose at least one file to continue.</p>}
      <div>{!mobileDetails && <Button variant="secondary" size="lg" disabled={busy || index === 0 || flow.hasCommittedProject || (filesLocked && index < 4)} onClick={() => edit(STAGES[index - 1].id)}><ArrowLeftIcon size={18} aria-hidden="true" />Back</Button>}<Button type="submit" variant="primary" size="lg" disabled={busy || !ready} isLoading={flow.state === 'publishing' || flow.isSavingDraft}>{label}<ArrowRightIcon size={18} aria-hidden="true" /></Button></div>
    </footer>}
    {flow.state === 'publishing' && <UnifiedPublishingProgress flow={flow} />}
  </form>;
}

function FileTitleField({ item, disabled, onRename }: { item: PreparedMedia; disabled: boolean; onRename: (id: string, title: string) => void }) {
  // The canonical rename trims on commit; retain editing whitespace locally so
  // typing a multi-word heading does not lose the space after each word.
  const [value, setValue] = useState(item.displayTitle);
  return <label className="unified-upload-field">Display title<input aria-label={`Display title for ${item.fileName}`} value={value} disabled={disabled} onChange={event => { setValue(event.target.value); onRename(item.id, event.target.value); }} /></label>;
}

function PresentationSettings({ flow, plan, disabled }: { flow: Flow; plan: ProjectPresentationPlan; disabled: boolean }) {
  const animated = flow.media.items.some(item => item.metadata?.projectRole === 'visual');
  const video = flow.media.items.find(item => item.metadata?.projectRole === 'video');
  const soundtrack = flow.media.items.find(item => item.metadata?.projectRole === 'soundtrack');
  const videoDuration = video?.metadata?.durationSeconds;
  const audioDuration = soundtrack?.metadata?.durationSeconds;
  return <div className="unified-upload-settings">
    {plan.type === 'audio' && animated && <>
      <label><input type="checkbox" checked={plan.loopArtwork} disabled={disabled} onChange={event => flow.setPresentationSetting('loopArtwork', event.target.checked)} /><span>Loop artwork until audio ends</span></label>
      <label><input type="checkbox" checked={plan.artworkConfirmed} disabled={disabled} onChange={event => flow.setPresentationSetting('artworkConfirmed', event.target.checked)} /><span>Use the video as muted artwork. The audio track supplies the sound and duration.</span></label>
    </>}
    {plan.mode === 'video-soundtrack' && <>
      <label className="unified-upload-field">Start uploaded audio at (seconds)<input type="number" min={0} step={0.1} value={plan.soundtrackStartSeconds} disabled={disabled} onChange={event => flow.setPresentationSetting('soundtrackStartSeconds', Math.max(0, Number(event.target.value) || 0))} /></label>
      {videoDuration !== undefined && audioDuration !== undefined ? <p>Use {formatDuration(plan.soundtrackStartSeconds)}–{formatDuration(plan.soundtrackStartSeconds + videoDuration)} of the {formatDuration(audioDuration)} soundtrack for the {formatDuration(videoDuration)} video. Originals stay intact.</p> : <p>Choose the main video and soundtrack. Their actual durations must be readable before continuing.</p>}
      <label><input type="checkbox" checked={plan.soundtrackConfirmed} disabled={disabled} onChange={event => flow.setPresentationSetting('soundtrackConfirmed', event.target.checked)} /><span>Use this soundtrack segment and mute the video’s original sound</span></label>
    </>}
    {plan.type === 'model' && <label><input type="checkbox" checked={plan.modelResourcesConfirmed} disabled={disabled} onChange={event => flow.setPresentationSetting('modelResourcesConfirmed', event.target.checked)} /><span>Use this model with the uploaded resources at the relative paths shown above</span></label>}
    {plan.type === 'package' && <p>A PDF or image preview is optional. A supplied ZIP stays intact; loose files appear together in Project files.</p>}
    {plan.type === 'reader' && <p>PDF pages expand in their current order. Images become pages in the same reader.</p>}
    {plan.type === 'case-study' && <p>Media sections follow the order above. Display titles become section headings; supporting files stay together in Project files.</p>}
  </div>;
}

function formatDuration(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return whole >= 3600 ? `${Math.floor(whole / 3600)}:${String(Math.floor(whole % 3600 / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}` : `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function UnifiedPublishingProgress({ flow }: { flow: Flow }) {
  const viewport = useDialogViewport();
  const dialog = useRef<HTMLElement>(null);
  useModalFocus(true, dialog, () => { /* The transport is cancelled explicitly. */ }, true);
  const uploading = flow.upload.isBusy;
  const cancelling = flow.upload.phase === 'cancelling';
  const fraction = uploading ? flow.upload.fraction : null;
  return <ModalPortal><div ref={viewport} className="portalink-confirmation-overlay modal-scrim"><section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="unified-publish-progress-title" className="portalink-confirmation">
    <LoaderCircleIcon aria-hidden="true" className="mx-auto mb-4 animate-spin" size={28} /><h2 id="unified-publish-progress-title">{cancelling ? 'Cancelling upload…' : uploading ? 'Uploading your files' : 'Publishing your project'}</h2>
    <p className="portalink-confirmation-description" role="status">{fraction !== null ? `${Math.round(fraction * 100)}% uploaded` : 'Please wait. Keep this screen open.'}</p>
    {uploading && <progress aria-label="Upload progress" value={fraction === null ? undefined : fraction} max={1} className="mt-4 w-full" />}
    {uploading && <div className="portalink-confirmation-actions"><Button disabled={cancelling} onClick={() => void flow.upload.cancel()}>{cancelling ? 'Cancelling…' : 'Cancel upload'}</Button></div>}
  </section></div></ModalPortal>;
}
