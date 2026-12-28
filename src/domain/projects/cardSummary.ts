export const CARD_SUMMARY_LIMIT = 80;

/** Match PostgreSQL's character limit, including characters outside the BMP. */
export function cardSummaryLength(value: string): number {
  return Array.from(value).length;
}

/** Keep typing spaces intact while turning pasted line breaks into one space. */
export function normalizeCardSummary(value: string): string {
  return value.replace(/[\r\n\u0085\u2028\u2029]+/gu, ' ');
}

export function limitCardSummary(value: string): string {
  return Array.from(normalizeCardSummary(value)).slice(0, CARD_SUMMARY_LIMIT).join('');
}

/** Service validation never silently shortens submitted author content. */
export function validateCardSummary(value?: string): string | null {
  if (!value) return null;
  if (/[\r\n\u0085\u2028\u2029]/u.test(value)) return 'Use one line for the card summary.';
  if (cardSummaryLength(value) > CARD_SUMMARY_LIMIT) return `Use ${CARD_SUMMARY_LIMIT} characters or fewer.`;
  return null;
}
