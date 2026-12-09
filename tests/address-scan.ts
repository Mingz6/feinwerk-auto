// What the demo-safety check reads as an address on a built page (tests/dist.test.ts, "sample phone and address only").
// Kept on its own so tests/address-scan.test.ts can run text that must pass and text that must fail against it without a build.
//
// It fails a page only on something exact, since it gates the owner's edits:
// - any Canadian postal code a visitor or a crawler reads (text, the attributes in SHOWN, JSON blocks, comments), in any
//   case and with a space, a dash or nothing between its halves: the sample address has none, so any postal code is a real one;
// - a JSON-LD streetAddress (or plain-text address) other than the sample street, or a JSON-LD postalCode;
// - a street other than the sample one in a place the site renders its address (the footer, the Visit block, the About card),
//   or such a place on the page whose address it can't read.
// What it does NOT catch: a street address with no postal code in free text ("Visit us at 2150 W Broadway"). Guessing at
// street shapes failed one line in ten of ordinary copy and still missed one real address in four (second review), so it went.
import { unescape as decode } from "../scripts/html-read.mjs";
import { en } from "../src/i18n/en.ts";
import { fr } from "../src/i18n/fr.ts";
import { zhHans } from "../src/i18n/zh-hans.ts";
import { zhHk } from "../src/i18n/zh-hk.ts";

/** The made-up street address the site shows. It has no postal code, so any postal code on a page is a real one. */
export const SAMPLE_STREET = "88 Sample Way";

/** Trimmed, with each run of spaces (no-break ones too) as one space. */
const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
/** The street of a rendered address, "88 Sample Way, Vancouver, BC": the part before the first comma. */
export const streetOf = (address: string) => collapse(address.split(",")[0]);

// "V6K 2E9", "v6k 2e9", "V6K2E9", "V6K-2E9", "V6K–2E9": any case, and one space of any kind, one dash of any kind, or nothing
// between the halves. Not inside a longer token or after a #: "#E0E0E0" is a colour, "…-K2M4P6-…" a verification key.
const DASH = "\\-\\u2010-\\u2015\\u2212";
const POSTAL_CODE = new RegExp(`(?<![#\\w${DASH}])[ABCEGHJ-NPRSTVXY]\\d[ABCEGHJ-NPRSTV-Z][\\s${DASH}]?\\d[ABCEGHJ-NPRSTV-Z]\\d(?![\\w${DASH}])`, "gi");

// Phrasing tags join text as a browser shows it ("88 <b>Sample</b> Way"). Any other tag ends a run of text,
// so a date in one element doesn't run into the heading or the review after it ("Oct 28, 2026" + "Road salt…").
const PHRASING = new Set(["a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "dfn", "em", "i", "kbd", "mark", "q", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr"]);
// The attributes a person or a search engine reads as text. A form field's placeholder and value are on screen too.
const SHOWN = new Set(["content", "alt", "title", "aria-label", "placeholder", "value"]);
const isSpace = (c: string | undefined) => c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f";
const TAG_NAME = /<(\/?)([a-z][^\s/>]*)/iy;

export type Page = { text: string; attrs: string[]; json: { type: string; body: string }[]; comments: string[] };

/**
 * A built page in one pass, the way a browser's tokenizer reads it: its text, the values of the attributes in SHOWN,
 * the body and type of each JSON script block, and its comments, which ship in the page source. Script and style
 * bodies are not text. Every search moves forward from where the last one stopped, so the time is in proportion to
 * the page's length whatever it holds. A tag or a quoted value that never closes ends the page there, as it does in
 * a browser, and a comment that never closes runs to the end.
 */
export const readPage = (html: string): Page => {
  const text: string[] = [];
  const attrs: string[] = [];
  const json: Page["json"] = [];
  const comments: string[] = [];
  const lower = html.toLowerCase();
  const n = html.length;
  let i = 0;
  scan: while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      text.push(html.slice(i));
      break;
    }
    text.push(html.slice(i, lt));
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      comments.push(html.slice(lt + 4, end < 0 ? n : end));
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    TAG_NAME.lastIndex = lt;
    const tag = TAG_NAME.exec(html);
    if (!tag) {
      // "<!DOCTYPE html>", "<?…>" and "</ …>" are skipped to their ">"; any other "<" is text, as in "a < b".
      if ("!?/".includes(html[lt + 1] ?? "x")) {
        const end = html.indexOf(">", lt);
        if (end < 0) break;
        i = end + 1;
      } else {
        text.push("<");
        i = lt + 1;
      }
      continue;
    }
    const closing = tag[1] === "/";
    const name = tag[2].toLowerCase();
    const values = new Map<string, string>();
    let j = TAG_NAME.lastIndex;
    // Attributes up to the ">" that ends the tag. A ">" inside a quoted value doesn't end it; the first of two same-named attributes counts.
    for (;;) {
      if (j >= n) break scan;
      if (html[j] === ">") break;
      if (isSpace(html[j]) || html[j] === "/") {
        j++;
        continue;
      }
      let k = j + 1;
      while (k < n && !isSpace(html[k]) && html[k] !== ">" && html[k] !== "/" && html[k] !== "=") k++;
      const attr = html.slice(j, k).toLowerCase();
      j = k;
      while (isSpace(html[j])) j++;
      let value = "";
      if (html[j] === "=") {
        j++;
        while (isSpace(html[j])) j++;
        const quote = html[j];
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, j + 1);
          if (end < 0) break scan;
          value = html.slice(j + 1, end);
          j = end + 1;
        } else {
          k = j;
          while (k < n && !isSpace(html[k]) && html[k] !== ">") k++;
          value = html.slice(j, k);
          j = k;
        }
      }
      if (!values.has(attr)) values.set(attr, value);
    }
    i = j + 1;
    if (!closing) for (const [attr, value] of values) if (SHOWN.has(attr)) attrs.push(decode(value));
    if (!closing && (name === "script" || name === "style")) {
      const end = lower.indexOf(`</${name}`, i);
      const type = (values.get("type") ?? "").trim().toLowerCase();
      if (name === "script" && type.includes("json")) json.push({ type, body: html.slice(i, end < 0 ? n : end) });
      if (end < 0) break;
      i = end; // its closing tag is read next
      continue;
    }
    text.push(PHRASING.has(name) ? " " : " | ");
  }
  return { text: decode(text.join("")), attrs, json, comments };
};

/** Every string in a page's JSON blocks (the i18n strings the page script shows, JSON-LD), or the raw text when a block doesn't parse. */
const jsonStrings = (page: Page) =>
  page.json.flatMap(({ body }) => {
    const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);
    try {
      return strings(JSON.parse(body));
    } catch {
      return [body];
    }
  });

/**
 * Every postal code a person or a search engine reads on a page: in its text, the attributes that hold text, the
 * strings of its JSON blocks and its comments. Each run of text, each attribute value, each JSON string and each comment
 * is read on its own (joined with " | ", which no postal code crosses), and any run of spaces, no-break ones included,
 * reads as one space.
 */
export const postalCodesIn = (html: string, page = readPage(html)): string[] => {
  const read = [page.text, ...page.attrs, ...jsonStrings(page), ...page.comments].join(" | ").replace(/\s+/g, " ");
  return [...read.matchAll(POSTAL_CODE)].map((m) => m[0]);
};

/**
 * What a page's JSON-LD says that the sample doesn't: every streetAddress must be the sample street (after trimming and
 * collapsing spaces), as must the street of an address written as plain text, and the sample has no postal code, so a
 * postalCode with anything in it is a real one.
 * A block that doesn't parse is skipped here, as a crawler skips it; its text still goes through the postal-code scan.
 */
export const jsonLdFaults = (html: string, page = readPage(html)): string[] =>
  page.json
    .filter((block) => block.type === "application/ld+json")
    .flatMap(({ body }) => {
      let data: unknown;
      try {
        data = JSON.parse(body);
      } catch {
        return [];
      }
      const faults: string[] = [];
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object")
          for (const [key, value] of Object.entries(v)) {
            if (key === "streetAddress" && collapse(String(value)) !== SAMPLE_STREET) faults.push(`streetAddress ${JSON.stringify(value)}`);
            else if (key === "address" && typeof value === "string" && streetOf(value) !== SAMPLE_STREET) faults.push(`address ${JSON.stringify(value)}`);
            else if (key === "postalCode" && collapse(String(value ?? "")) !== "") faults.push(`postalCode ${JSON.stringify(value)}`);
            else walk(value);
          }
      };
      walk(data);
      return faults;
    });

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// The heading the footer's Address row and the Visit block carry, in each page language: "Address", "Adresse", "地址".
const LABEL = [...new Set([en, fr, zhHans, zhHk].flatMap((t) => [t["footer.address"], t["visit.address"]]))].map(escape).join("|");
// An opening tag with any attributes. [^<>] keeps each try inside one tag, so a page of unclosed tags is still read in one pass.
const open = (tag: string) => String.raw`<${tag}(?:\s[^<>]*)?>`;
// What an address element holds, as a visitor reads it: text, phrasing tags and line breaks, so a Maps link or a <span>
// around the street is read through, and a <br> reads as the comma it stands for. Any other tag ends it. A tag never
// holds "<", so each try still moves forward through the page.
const PHRASING_TAG = String.raw`</?(?:${[...PHRASING, "br"].join("|")})(?:[\s/][^<>]*)?>`;
const CONTENT = String.raw`((?:[^<]|${PHRASING_TAG})*)`;
const textOf = (content: string) => collapse(decode(content.replace(/<br\b[^>]*>/gi, ", ").replace(/<[^>]*>/g, "")));
export const FOOTER = "the footer's Address row";
/**
 * The places the site renders its address, each from site.json's street, city and region (src/components/Footer.astro,
 * Visit.astro, src/views/About.astro): the footer on every page, the Visit block on the home and contact pages,
 * and the About page's "Finding the unit" card. The site has no <address> element and no JSON-LD.
 */
const SHOWN_AT: [where: string, marker: RegExp, re: RegExp][] = [
  // The footer's contact list, not <footer>: a review quote may carry its own <footer>.
  [FOOTER, /\sclass="(?:[^"]*\s)?footer-contact[\s"]/g, new RegExp(String.raw`${open("dt")}(?:${LABEL})</dt>\s*${open("dd")}${CONTENT}</dd>`, "g")],
  ["the Visit block", /\sdata-section="visit"/g, new RegExp(String.raw`${open("h3")}(?:${LABEL})</h3>\s*${open("p")}${CONTENT}</p>`, "g")],
  [
    "the About page's Finding the unit card",
    /\sid="find-title"/g,
    new RegExp(String.raw`<h2\s[^<>]*\bid="find-title"[^<>]*>[^<]*</h2>\s*${open("p")}${CONTENT}</p>`, "g"),
  ],
];
/**
 * The address in each place the site renders one, decoded, as a visitor reads it. A place whose marker is on the page
 * (the footer's contact list, the Visit section, the About card's heading) but whose address the pattern can't read gives an empty
 * address, which is no sample: markup the check no longer knows must fail, not pass a real address unread.
 */
export const shownAddresses = (html: string) =>
  SHOWN_AT.flatMap(([where, marker, re]) => {
    const read = [...html.matchAll(re)].map((m) => ({ where, address: textOf(m[1]) }));
    const unread = (html.match(marker)?.length ?? 0) - read.length;
    return [...read, ...Array.from({ length: Math.max(0, unread) }, () => ({ where, address: "" }))];
  });
