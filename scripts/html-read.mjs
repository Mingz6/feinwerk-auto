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
 * The decoded values of the named attributes, wherever they are in the file, in any case of the name.
 * Each match starts at one of these names, so a stray `x="` in text or a script can't open a match and swallow the next link.
 */
export const attrValues = (html, ...names) => [...html.matchAll(new RegExp(`\\s(?:${names.join("|")})="([^"]*)"`, "gi"))].map((m) => unescape(m[1]));

/** The bare strings in a CSS image-set(), which a browser loads as it loads a url(): image-set("a.png" 1x, "b.png" 2x). */
export const imageSetUrls = (css) =>
  [...css.matchAll(/image-set\(((?:[^()]|\([^()]*\))*)\)/gi)].flatMap((m) => [...m[1].matchAll(/(?:^|,)\s*(["'])([^"']+)\1/g)].map((s) => s[2]));
