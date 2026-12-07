/**
 * Lower case without accents, so "Révision" matches "revision". NFKD also turns full-width ＢＭＷ
 * (a Chinese keyboard in full-width mode) into BMW, and curly apostrophes (iOS Smart Punctuation)
 * become the straight one the dictionaries use.
 */
export const fold = (s: string): string =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[\u2018\u2019\u02bc\u2032]/g, "'").toLowerCase();

/** Every word of the query appears in the text; an empty query matches everything. */
export const matches = (query: string, text: string): boolean => {
  const hay = fold(text);
  return fold(query).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
};
