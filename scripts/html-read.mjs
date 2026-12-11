// How the checks read a built page, shared by scripts/check-links.mjs and tests/dist.test.ts so the two can't drift.

const NAMED = { quot: '"', apos: "'", amp: "&", lt: "<", gt: ">", nbsp: "\u00a0" };

/** Character references decoded as a browser decodes them: &quot;, &#39;, &#x27; and the like. An unknown name or an out-of-range number stays as written. */
export const unescape = (s) =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (m, dec, hex, name) => {
    if (name) return Object.hasOwn(NAMED, name) ? NAMED[name] : m;
    const c = dec ? Number(dec) : parseInt(hex, 16);
    return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
  });

/**
 * The decoded values of the named attributes, wherever they are in the file, in any case of the name, in double or
 * single quotes, with or without spaces around the =. Markdown keeps raw HTML as written, so a post can carry src='…'.
 * Each match starts at one of these names, so a stray `x="` in text or a script can't open a match and swallow the next link.
 */
export const attrValues = (html, ...names) =>
  [...html.matchAll(new RegExp(`\\s(?:${names.join("|")})\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "gi"))].map((m) => unescape(m[1] ?? m[2]));
