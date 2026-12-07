// What the demo-safety check reads as an address on a built page (tests/dist.test.ts, "sample phone and address only").
// Kept on its own so tests/address-scan.test.ts can run text that must pass and text that must fail against it without a build.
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

// "V6K 2E9", "V6K2E9", "V6K-2E9". Not inside a longer token or after a #: "#E0E0E0" is a colour, "…-K2M4P6-…" a verification key.
const POSTAL_CODE = /(?<![#\w-])[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d(?![\w-])/g;
const DIRECTION = String.raw`(?:[NSEW]\.?|North|South|East|West)\s+`;
// Capitalized words that are no part of a street's name: the small words a title-case heading capitalizes ("5 Checks Before
// Your Road Trip", "3 Ways To Drive Safer"), units of time ("1 Hour Express Lane", "30 Minute Test Drive") and car words.
const NOT_NAME = "A|An|The|To|For|From|Before|After|Your|Our|My|Their|On|In|At|Of|And|Or|With|By|Into|Per|Every|Hours?|Minutes?|Days?|Weeks?|Months?|Years?|Wheel|Test|Speed";
// A street's own name: a capitalized word, a numbered street ("W 4th Ave", "E 22nd Ave") or Richmond's "No. 3".
const NAME = String.raw`(?:(?!(?:${NOT_NAME})\s)\p{Lu}[\p{L}'.-]*|\d{1,3}(?:st|nd|rd|th)|No\.\s?\d{1,2})\s+`;
const TYPE = "St|Street|Ave|Avenue|Way|Rd|Road|Blvd|Boulevard|Dr|Drive|Hwy|Highway|Cres|Crescent|Pl|Place|Ln|Lane|Ct|Court";
// "2150 W Broadway", "1500 West Georgia St", "1234, rue Main": a number, then a street name, then its type.
// The name is what keeps "4 Drive modes" and "5 Way valve" out. Broadway and Kingsway are addresses with no type.
// Vancouver's Broadway is always East or West ("2150 W Broadway", "2150, Broadway Ouest"): "Since 2019 Broadway…" is a year.
// French "route" is left out: "la 1 route Panoramique" is copy, not an address.
// Known limit: a title-case heading with a count, a word and then Road, Drive or Highway ("The 3 Best Road Trips") reads as
// a street. The site writes headings in sentence case ("3 best road trips"), which passes.
const BROADWAY = String.raw`${DIRECTION}Broadway|Broadway\s+(?:East|West|Est|Ouest)`;
// A number after these words is a year or a highway exit, not a street number: "Since 2019 Main Street…", "Exit 28 Grandview Highway".
// ("by" and "from" stay out: "drop by 2150 W Broadway", "we moved from 2150 W Broadway".)
const NOT_AFTER = String.raw`(?<!\b(?:[Ss]ince|[Ii]n|[Uu]ntil|[Aa]fter|[Dd]uring|[Ee]xit|[Ss]ortie|[Dd]epuis|[Ee]n|[Aa]près|[Pp]endant)\s+)`;
// A street number takes a comma only in French ("1234, rue Main", "88, Sample Way"), so a year and its comma
// before a street's name is a sentence: "By 2026, Commercial Drive…". A French address keeps its comma whatever the number.
const NOT_YEAR = String.raw`(?<!\b(?:19|20)\d\d)`;
const STREET_ADDRESS = new RegExp(
  String.raw`${NOT_AFTER}\b\d{1,5}[A-Z]?(?:(?:${NOT_YEAR},)?\s+(?:(?:${DIRECTION})?(?:${NAME}){1,3}(?:${TYPE})|${BROADWAY}|(?:${DIRECTION})?Kingsway)\b|,?\s+(?:rue|avenue|boulevard|chemin)\s+\p{Lu})`,
  "gu",
);

// Phrasing tags join text as a browser shows it ("88 <b>Sample</b> Way"). Any other tag ends a run of text,
// so a date in one element doesn't run into the heading or the review after it ("Oct 28, 2026" + "Road salt…").
const PHRASING = new Set(["a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "dfn", "em", "i", "kbd", "mark", "q", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr"]);
// The attributes a person or a search engine reads as text. A form field's placeholder and value are on screen too.
const SHOWN = new Set(["content", "alt", "title", "aria-label", "placeholder", "value"]);
const isSpace = (c: string | undefined) => c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f";
const TAG_NAME = /<(\/?)([a-z][^\s/>]*)/iy;

export type Page = { text: string; attrs: string[]; json: { type: string; body: string }[] };

/**
 * A built page in one pass, the way a browser's tokenizer reads it: its text, the values of the attributes in SHOWN,
 * and the body and type of each JSON script block. Script and style bodies are not text.
 * Every search moves forward from where the last one stopped, so the time is in proportion to the page's length
 * whatever it holds. A tag, a quoted value or a comment that never closes ends the page there, as it does in a browser.
 */
export const readPage = (html: string): Page => {
  const text: string[] = [];
  const attrs: string[] = [];
  const json: Page["json"] = [];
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
  return { text: decode(text.join("")), attrs, json };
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
 * Every postal code and street address a person or a search engine reads on a page, the sample one included:
 * its text, the attributes that hold text and the strings of its JSON blocks. Each run of text, each attribute value and
 * each JSON string is read on its own (joined with " | ", which no pattern crosses), and any run of spaces,
 * no-break ones included, reads as one space.
 */
export const addressesIn = (html: string): string[] => {
  const page = readPage(html);
  const read = [page.text, ...page.attrs, ...jsonStrings(page)].join(" | ").replace(/\s+/g, " ");
  // "88, Sample Way" is how a French page may write the sample: the comma after the number is no part of the street.
  return [...read.matchAll(POSTAL_CODE), ...read.matchAll(STREET_ADDRESS)].map((m) => m[0].replace(/^(\d+[A-Z]?),/, "$1"));
};

/**
 * What a page's JSON-LD says that the sample doesn't: every streetAddress must be the sample street (after trimming and
 * collapsing spaces), and the sample has no postal code, so a postalCode with anything in it is a real one.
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
export const FOOTER = "the footer's Address row";
/**
 * The places the site renders its address, each from site.json's street, city and region (src/components/Footer.astro,
 * Visit.astro, src/views/About.astro): the footer on every page, the Visit block on the home and contact pages,
 * and the About page's "Finding the unit" card. The site has no <address> element and no JSON-LD.
 */
const SHOWN_AT: [where: string, re: RegExp][] = [
  [FOOTER, new RegExp(String.raw`${open("dt")}(?:${LABEL})</dt>\s*${open("dd")}([^<]*)</dd>`, "g")],
  ["the Visit block", new RegExp(String.raw`${open("h3")}(?:${LABEL})</h3>\s*${open("p")}([^<]*)</p>`, "g")],
  ["the About page's Finding the unit card", new RegExp(String.raw`<h2\s[^<>]*\bid="find-title"[^<>]*>[^<]*</h2>\s*${open("p")}([^<]*)</p>`, "g")],
];
/** The address in each place the site renders one, decoded, as a visitor reads it. */
export const shownAddresses = (html: string) =>
  SHOWN_AT.flatMap(([where, re]) => [...html.matchAll(re)].map((m) => ({ where, address: collapse(decode(m[1])) })));
