// What the demo-safety check reads as an address on a built page (tests/dist.test.ts, "sample phone and address only").
// Kept on its own so tests/address-scan.test.ts can run text that must pass and text that must fail against it without a build.
import { unescape as decode } from "../scripts/html-read.mjs";

/** The made-up street address the site shows. It has no postal code, so any postal code on a page is a real one. */
export const SAMPLE_STREET = "88 Sample Way";

const POSTAL_CODE = /\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d\b/g;
// "2150 W Broadway", "1500 West Georgia St", "1234, rue Main": a number, then a street name with its type.
const STREET_ADDRESS =
  /\b\d{1,5}[A-Z]?,?\s+(?:(?:[NSEW]\.?\s+)?(?:\p{Lu}[\p{L}'.-]*\s+){0,3}(?:St|Street|Ave|Avenue|Way|Rd|Road|Blvd|Boulevard|Dr|Drive|Hwy|Highway|Cres|Crescent|Pl|Place|Ln|Lane|Ct|Court|Broadway|Kingsway)\b|(?:rue|avenue|boulevard|chemin|route)\s+\p{Lu})/gu;

/**
 * Every string in a page's JSON blocks (the i18n strings the page script shows, JSON-LD), or the raw text when a block doesn't parse.
 * Joined with " | ", not a space, so the end of one string and the start of the next ("Step 4", "Drive in") can't read as an address.
 */
const jsonText = (html: string) =>
  [...html.matchAll(/<script\b[^>]*application\/(?:ld\+)?json[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => {
      const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);
      try {
        return strings(JSON.parse(m[1])).join(" | ");
      } catch {
        return m[1];
      }
    })
    .join(" | ");

/** Every postal code and street address in a page's text, attributes and JSON blocks, the sample one included. */
export const addressesIn = (html: string): string[] => {
  // Script blocks go, but not their JSON: a JSON-LD address is what a search engine reads.
  const shown = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "");
  const words = `${decode(shown.replace(/<[^>]*>/g, " "))} ${[...shown.matchAll(/\s(?:content|alt|title|aria-label)="([^"]*)"/g)].map((m) => decode(m[1])).join(" ")} ${jsonText(html)}`;
  return [...words.matchAll(POSTAL_CODE), ...words.matchAll(STREET_ADDRESS)].map((m) => m[0]);
};
