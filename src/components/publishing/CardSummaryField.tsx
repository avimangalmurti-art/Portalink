import React from 'react';
import { ProfileField } from '../profile/ProfileField';
import { CARD_SUMMARY_LIMIT, cardSummaryLength, limitCardSummary } from '../../domain/projects/cardSummary';

const CARD_SUMMARY_HINT = 'Shown when people hover over your project. If empty, we use the start of your description.';

/** One optional, single-line note using the surrounding authoring field styles. */
export function CardSummaryField({ id, value = '', onChange, disabled = false, error, optionalParentheses = false, setup = false }: {
  id: string;
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string | null;
  optionalParentheses?: boolean;
  setup?: boolean;
}) {
  const length = cardSummaryLength(value);
  const nearLimit = length >= CARD_SUMMARY_LIMIT * .8;
  const change = (next: string) => onChange(limitCardSummary(next));
  const counter = `${length}/${CARD_SUMMARY_LIMIT}`;
  // The shared helper counts Unicode characters; native maxLength counts UTF-16
  // units and would stop an all-emoji summary before its authored limit.
  if (!setup) return <ProfileField id={id} label="Card summary" optional optionalParentheses={optionalParentheses}
    value={value} hint={CARD_SUMMARY_HINT} error={error} disabled={disabled} onChange={change}
    status={nearLimit ? { tone: 'neutral', message: counter, icon: <span className="sr-only">Characters used:</span> } : undefined} />;

  const hintId = `${id}-hint`, countId = `${id}-count`, errorId = `${id}-error`;
  return <div className="project-setup-description">
    <label htmlFor={id}>Card summary <span className="project-setup-optional">(optional)</span></label>
    <input id={id} type="text" data-ui-shape="field" value={value} disabled={disabled}
      aria-invalid={error ? true : undefined} aria-describedby={[hintId, nearLimit ? countId : null, error ? errorId : null].filter(Boolean).join(' ')}
      onChange={event => change(event.target.value)} />
    <div className="flex items-start justify-between gap-3 text-[12px] font-normal leading-relaxed text-[var(--text-secondary)]">
      <p id={hintId}>{CARD_SUMMARY_HINT}</p>
      {nearLimit && <span id={countId} role="status" className="shrink-0 tabular-nums"><span className="sr-only">Characters used: </span>{counter}</span>}
    </div>
    {error && <p id={errorId} role="alert" className="text-[12px] font-normal text-[var(--status-danger)]">{error}</p>}
  </div>;
}
