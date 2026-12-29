import React from 'react';
import { FormattedText } from '../text/FormattedText';
import { projectDetailsMetadata } from './projectDetailsLayout';

/** The same metadata and complete prose in private About and public details. */
export function ProjectAboutContent({ pageCount, publishedAt, projectSummary, contentTypefaceStack }: {
  pageCount: number | null; publishedAt?: string; projectSummary: string; contentTypefaceStack?: string;
}) {
  const metadata = projectDetailsMetadata(pageCount, publishedAt);
  return <>
    {metadata && <p className="project-details-about-metadata">{metadata}</p>}
    {projectSummary.trim().length > 0 && <FormattedText text={projectSummary} className="project-details-description"
      style={{ fontFamily: contentTypefaceStack, marginTop: metadata ? undefined : 0 }} />}
  </>;
}
