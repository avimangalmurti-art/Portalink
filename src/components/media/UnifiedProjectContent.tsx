import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ProjectAttachment } from '../../types/domain';
import type { ProjectPresentationPlan } from '../../types/projectPresentation';
import { readProjectPresentation } from '../../features/publishing/projectPresentation';
import { formatFileSize } from '../../features/publishing/mediaRules';
import { usePresentation } from '../../presentation/usePresentation';
import { FormattedText } from '../text/FormattedText';
import { AttachmentRenderer } from './AttachmentRenderer';
import { UnifiedVideoPlayer } from './UnifiedVideoPlayer';
import './unified-project-content.css';

export type UnifiedProjectContentProps = {
  projectId: string; attachments: ProjectAttachment[]; plan?: ProjectPresentationPlan; title?: string;
  description?: string; categoryLabel?: string; active?: boolean; preview?: boolean; showFiles?: boolean;
  showMediaInteractions?: boolean; isOwner?: boolean; onClose?: () => void; compact?: boolean;
  showTextTooltips?: boolean;
  onDocumentPageCountResolved?: (id: string, count: number) => void;
};
const noAction = () => undefined;
const AudioAttachment = lazy(() => import('./AudioAttachment').then(module => ({ default: module.AudioAttachment })));
const ModelAttachment = lazy(() => import('./ModelAttachment').then(module => ({ default: module.ModelAttachment })));

export function UnifiedProjectFiles({ attachments, all = false, projectId = 'project-files', showTextTooltips = true }: { attachments: readonly ProjectAttachment[]; all?: boolean; projectId?: string; showTextTooltips?: boolean }) {
  const [openedDocument, setOpenedDocument] = useState<string | null>(null);
  const files = all ? attachments : attachments.filter(file => ['support', 'source'].includes(file.metadata?.projectRole ?? ''));
  if (!files.length) return null;
  return <details className="unified-project-files"><summary>Project files ({files.length})</summary>
    <ul>{files.map(file => <li key={file.id}><div><strong>{file.displayName || file.fileName}</strong>
      <span>{file.fileName} · {file.typeLabel}{file.sizeBytes > 0 ? ` · ${formatFileSize(file.sizeBytes)}` : ''}</span></div>
      {file.sourceUrl ? <a href={file.sourceUrl} target="_blank" rel="noopener noreferrer">Open original</a>
        : file.kind === 'document' && file.openPdfRanges ? <button type="button" aria-expanded={openedDocument === file.id}
          onClick={() => setOpenedDocument(value => value === file.id ? null : file.id)}>{openedDocument === file.id ? 'Close document' : 'Read original'}</button>
          : <span>Currently unavailable</span>}
      {openedDocument === file.id && file.openPdfRanges && <div className="unified-document unified-original-document">
        <AttachmentRenderer projectId={projectId} projectTitle={file.displayName} attachment={file} usePdfRanges imageColumns={1}
          verticalReading manageReadingScroll={false} showMediaInteractions={false} showTextTooltips={showTextTooltips} onClose={noAction} />
      </div>}
    </li>)}</ul>
  </details>;
}

/** The same composition is used for draft review and saved projects. Layout follows the presentation host. */
export function UnifiedProjectContent({ projectId, attachments, plan: suppliedPlan, title, description, categoryLabel,
  active = true, preview = false, showFiles = true, showMediaInteractions = false, showTextTooltips = true, isOwner = false, onClose = noAction, compact = false,
  onDocumentPageCountResolved }: UnifiedProjectContentProps) {
  const presentation = usePresentation(), plan = suppliedPlan ?? readProjectPresentation(attachments);
  const root = useRef<HTMLDivElement>(null);
  const [trackId, setTrackId] = useState<string | null>(null);
  const ordered = [...attachments].sort((a, b) => a.order - b.order);
  const role = (value: string) => ordered.filter(file => file.metadata?.projectRole === value);
  const tracks = role(plan?.mode === 'audio-collection' ? 'track' : 'audio');
  const track = tracks.find(file => file.id === trackId) ?? tracks[0];
  const artwork = role('artwork')[0], visual = role('visual')[0], video = role('video')[0], poster = role('poster')[0];
  useEffect(() => {
    const host = root.current;
    const stop = () => host?.querySelectorAll<HTMLMediaElement>('audio,video').forEach(media => media.pause());
    if (!active) stop();
    return stop;
  }, [active, projectId]);
  const renderFile = (file: ProjectAttachment) => <div className={file.kind === 'document' ? 'unified-document' : 'unified-media-stage'}>
    <AttachmentRenderer projectId={projectId} projectTitle={title ?? ''} attachment={file} videoActive={active} inlinePreview={preview}
      imagePages={[file]} imageColumns={1} usePdfRanges={Boolean(file.openPdfRanges)} verticalReading manageReadingScroll={false} showMediaInteractions={showMediaInteractions}
      showTextTooltips={showTextTooltips} isOwner={isOwner} onClose={onClose} onDocumentPageCountResolved={onDocumentPageCountResolved} />
  </div>;
  if (!plan) return null;
  let content: React.ReactNode;
  if (plan.type === 'audio') content = track ? <>
    <div className="unified-audio-stage"><AudioAttachment attachment={track} active={active} title={track.displayName}
      artwork={artwork?.sourceUrl ? { url: artwork.sourceUrl, alt: artwork.displayName } : undefined}
      audioVisual={visual} loopArtwork={plan.loopArtwork} roleBasedArtwork showTextTooltips={showTextTooltips} /></div>
    {plan.mode === 'audio-collection' && <ol className="unified-track-list" aria-label="Tracks">{tracks.map(file => <li key={file.id}>
      <button type="button" aria-current={file.id === track.id ? 'true' : undefined} onClick={() => setTrackId(file.id)}>{file.displayName}</button>
    </li>)}</ol>}
  </> : <p role="status">No audio track is available.</p>;
  else if (plan.type === 'video') content = video ? <UnifiedVideoPlayer key={video.id} video={video}
    soundtrack={plan.mode === 'video-soundtrack' ? role('soundtrack')[0] : undefined} start={plan.soundtrackStartSeconds}
    poster={poster?.sourceUrl ?? undefined} active={active} /> : <p role="status">No video is available.</p>;
  else if (plan.type === 'model') {
    const model = role('model')[0];
    content = model ? <div className="unified-model-stage"><ModelAttachment attachment={model} resources={role('dependency')} /></div>
      : <p role="status">No model is available.</p>;
  } else if (plan.type === 'package') {
    const intro = role('preview')[0];
    content = intro ? renderFile(intro) : <p>Original project files</p>;
  } else if (plan.type === 'case-study') content = <div className="unified-case-study">{role('section').map(file => <section key={file.id}>
    <h3>{file.displayName || file.fileName}</h3>
    {file.kind === 'image' && file.sourceUrl ? <img src={file.sourceUrl} alt={file.displayName} loading="lazy" />
      : file.kind === 'video' ? <UnifiedVideoPlayer video={file} active={active} />
        : file.kind === 'audio' ? <AudioAttachment attachment={file} active={active} showTextTooltips={showTextTooltips} /> : renderFile(file)}
  </section>)}</div>;
  else {
    const pages = role(plan.type === 'reader' ? 'page' : 'image');
    content = <div className="unified-reading-preview">{pages.map(file => <section key={file.id}>{file.kind === 'image' && file.sourceUrl
      ? <img src={file.sourceUrl} alt={file.displayName} loading="lazy" /> : renderFile(file)}</section>)}</div>;
  }
  return <div ref={root} className="unified-project-content" data-unified-project-type={plan.type} data-unified-layout={presentation} data-unified-compact={compact || undefined}
    onPlayCapture={plan.type === 'case-study' ? event => {
      const playing = event.target;
      root.current?.querySelectorAll<HTMLMediaElement>('audio,video').forEach(media => { if (media !== playing) media.pause(); });
    } : undefined}>
    {(title || categoryLabel) && <header>{title && <h2>{title}</h2>}{categoryLabel && <p>{categoryLabel}</p>}</header>}
    {description && <FormattedText text={description} className="unified-project-introduction" />}
    <Suspense fallback={<p role="status">Loading project media…</p>}>{content}</Suspense>
    {showFiles && <UnifiedProjectFiles attachments={ordered} all={plan.type === 'package'} projectId={projectId} showTextTooltips={showTextTooltips} />}
  </div>;
}
