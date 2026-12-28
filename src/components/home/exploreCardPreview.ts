/** Explicit author copy wins; older projects keep their bounded description excerpt. */
export function exploreCardPreviewSource(project: { summary: string; cardSummary?: string }): string {
  return project.cardSummary?.trim() || project.summary;
}

/** The transport supplies a bounded excerpt; layout chooses whole words only. */
export function fitExploreCardPreview(summary: string, title: string, fits: (text: string) => boolean): string {
  const normalize = (value: string) => value.replace(/\s+/gu, ' ').trim();
  let text = normalize(summary);
  const comparable = (value: string) => normalize(value).replace(/[.!?…]+$/u, '').toLocaleLowerCase();
  if (!text || comparable(text) === comparable(title)) return '';

  // Keep measurement bounded even if an older/local source supplies a full note.
  if (text.length > 1024) {
    const boundary = text.lastIndexOf(' ', 1024);
    if (boundary < 1) return '';
    text = `${text.slice(0, boundary)}...`;
  }
  if (fits(text)) return text;

  const words = text.replace(/(?:\.\.\.|…)$/u, '').trim().split(' ');
  let lower = 0;
  let upper = words.length;
  while (lower < upper) {
    const count = Math.ceil((lower + upper) / 2);
    if (fits(`${words.slice(0, count).join(' ')}...`)) lower = count;
    else upper = count - 1;
  }
  return lower ? `${words.slice(0, lower).join(' ')}...` : '';
}
