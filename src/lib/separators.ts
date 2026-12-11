// A phone may wrap at an ordinary space. Before "·" and "–" the space is a no-break one, so a line ends
// "Mercedes-Benz ·" or "8:00 a.m. –" and the next one never starts with the separator (docs/decisions.md).
// The pages get this from t() and range() in src/i18n; the browser script can't import those without the
// dictionaries, so the rule lives here, where both can reach it.

/** A no-break space before every "·" and "–" that follows an ordinary one. */
export const bindSeparators = (s: string): string => s.replace(/[^\S\u00a0]+([·–])/g, "\u00a0$1");

/** "8 h – 18 h", "$500 – $800": a range whose dash stays on the first line. */
export const range = (from: string, to: string): string => `${from}\u00a0– ${to}`;

/** "BMW · MINI · N20", "Friday, December 11 · 8:30 a.m.": parts joined by a dot that stays on the line it follows. Empty parts drop out. */
export const dotted = (...parts: string[]): string => bindSeparators(parts.filter(Boolean).join(" · "));
