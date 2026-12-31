import React from 'react';
import { FormattedText } from '../components/text/FormattedText';
import { citationProjectPath, type CitationItem } from '../features/citations/model';

/** Project citations open the whole work; they never choose one of its pages. */
export function CitationProjectPreview({item}:{item:CitationItem}) {
  if(item.kind!=='project')return null;
  const path=citationProjectPath(item);
  return <div className="citation-project-preview">
    {item.coverSourceUrl&&<img src={item.coverSourceUrl} alt={`${item.projectTitle} cover`} />}
    <p>{item.creator}{item.madeOn?` · ${item.madeOn}`:''}</p>
    {item.projectSummary&&<FormattedText text={item.projectSummary} />}
    {path&&<a href={path}>Open project</a>}
  </div>;
}
