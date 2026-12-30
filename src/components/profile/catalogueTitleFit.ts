/** Ellipsize at a word boundary rather than slicing the last visible word. */
export function fitCatalogueProjectTitle(title: string, fits: (value: string) => boolean): string {
  const text = title.replace(/\s+/gu, ' ').trim();
  if (fits(text)) return text;
  const words = text.split(' ');
  let lower = 0;
  let upper = words.length;
  while (lower < upper) {
    const length = Math.ceil((lower + upper) / 2);
    if (fits(`${words.slice(0, length).join(' ')}...`)) lower = length;
    else upper = length - 1;
  }
  return lower ? `${words.slice(0, lower).join(' ')}...` : fits('...') ? '...' : '';
}
