// What the demo-safety check reads as an address on a built page (tests/dist.test.ts, "sample phone and address only").
// Kept on its own so tests/address-scan.test.ts can run text that must pass and text that must fail against it without a build.
import { attrValues, unescape as decode } from "../scripts/html-read.mjs";

/** The made-up street address the site shows. It has no postal code, so any postal code on a page is a real one. */
export const SAMPLE_STREET = "88 Sample Way";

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

/** Every string in a page's JSON blocks (the i18n strings the page script shows, JSON-LD), or the raw text when a block doesn't parse. */
const jsonStrings = (html: string) =>
  [...html.matchAll(/<script\b[^>]*application\/(?:ld\+)?json[^>]*>([\s\S]*?)<\/script>/g)].flatMap((m) => {
    const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);
    try {
      return strings(JSON.parse(m[1]));
    } catch {
      return [m[1]];
    }
  });

// Phrasing tags join text as a browser shows it ("88 <b>Sample</b> Way"). Any other tag ends a run of text,
// so a date in one element doesn't run into the heading or the review after it ("Oct 28, 2026" + "Road salt…").
const PHRASING = new Set(["a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "dfn", "em", "i", "kbd", "mark", "q", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr"]);

/**
 * Every postal code and street address a person or a search engine reads on a page, the sample one included:
 * its text, the attributes that hold text and the strings of its JSON blocks. Each run of text, each attribute value and
 * each JSON string is read on its own (joined with " | ", which no pattern crosses), and any run of spaces,
 * no-break ones included, reads as one space.
 */
export const addressesIn = (html: string): string[] => {
  // Script blocks go, but not their JSON: a JSON-LD address is what a search engine reads.
  const shown = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "");
  const text = decode(shown.replace(/<\/?([a-z][\w-]*)[^>]*>|<[^>]*>/gi, (_, tag?: string) => (tag && PHRASING.has(tag.toLowerCase()) ? " " : " | ")));
  // A form field's placeholder and value are on screen too.
  const attrs = attrValues(shown, "content", "alt", "title", "aria-label", "placeholder", "value");
  const read = [text, ...attrs, ...jsonStrings(html)].join(" | ").replace(/\s+/g, " ");
  // "88, Sample Way" is how a French page may write the sample: the comma after the number is no part of the street.
  return [...read.matchAll(POSTAL_CODE), ...read.matchAll(STREET_ADDRESS)].map((m) => m[0].replace(/^(\d+[A-Z]?),/, "$1"));
};
