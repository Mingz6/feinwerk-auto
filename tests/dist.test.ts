// Demo-safety checks over the built site. Run after `npm run build`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { attrValues, imageSetUrls, unescape as decode } from "../scripts/html-read.mjs";
import { FOOTER, jsonLdFaults, postalCodesIn, SAMPLE_STREET, shownAddresses, streetOf } from "./address-scan.ts";
import { en } from "../src/i18n/en.ts";
import { fr } from "../src/i18n/fr.ts";
import { zhHans } from "../src/i18n/zh-hans.ts";
import { zhHk } from "../src/i18n/zh-hk.ts";

const DIST = "dist";
const BASE = "/feinwerk-auto/";
const disclaimers: Record<string, string> = {
  "en-CA": en["footer.disclaimer"],
  "fr-CA": fr["footer.disclaimer"],
  "zh-Hans": zhHans["footer.disclaimer"],
  "zh-HK": zhHk["footer.disclaimer"],
};
const sources: Record<string, string> = {
  "en-CA": en["footer.source"],
  "fr-CA": fr["footer.source"],
  "zh-Hans": zhHans["footer.source"],
  "zh-HK": zhHk["footer.source"],
};
const strips: Record<string, string> = {
  "en-CA": en["strip.label"],
  "fr-CA": fr["strip.label"],
  "zh-Hans": zhHans["strip.label"],
  "zh-HK": zhHk["strip.label"],
};

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
const srcsetUrls = (html: string) => attrValues(html, "srcset", "imagesrcset").flatMap((v: string) => v.split(",").map((c) => c.trim().split(/\s+/)[0]));
// url() and the bare strings of an image-set(), which a browser loads as it loads a url().
const cssUrls = (code: string) => [...[...code.matchAll(/url\(\s*["']?([^"')]*)/g)].map((m) => m[1]), ...imageSetUrls(code)];
const cssImports = (code: string) => [...code.matchAll(/@import\s*["']([^"']*)/g)].map((m) => m[1]);
// A North American number in any common format, with plain or no-break spaces and any dash, or written as one run of
// digits ("6048721234", "+16048721234", wa.me/16048721234). A run of digits counts only in the shape of a real number
// (area code and exchange start 2-9) and only on its own, so a hash or a size in a file name is no number.
const PHONE = /(?<!\d)(?:\+?1[\s.\-\u2010-\u2015\u2212]?)?\(?\d{3}\)?[\s.\-\u2010-\u2015\u2212]\d{3}[\s.\-\u2010-\u2015\u2212]\d{4}(?!\d)|(?<![\w+])\+?1?[2-9]\d{2}[2-9]\d{6}(?!\w)/g;

assert.ok(existsSync(DIST), "dist/ is missing: run `npm run build` first");
const pages = walk(DIST).filter((f) => f.endsWith(".html"));

test("dist has the English, French, Simplified and Cantonese version of every page", () => {
  const rel = pages.map((p) => relative(DIST, p).replaceAll("\\", "/"));
  const english = rel.filter((p) => p !== "404.html" && !/^(fr|zh-hans|zh-hk)\//.test(p));
  assert.ok(english.includes("index.html"));
  for (const p of english) for (const x of ["fr/", "zh-hans/", "zh-hk/"]) assert.ok(rel.includes(x + p), x + p);
});

for (const file of pages) {
  const name = relative(DIST, file);
  const html = readFileSync(file, "utf8");
  const lang = html.match(/<html[^>]*\blang="([^"]+)"/)?.[1] ?? "";

  test(`${name}: noindex, nofollow`, () => {
    // Crawlers look for it in <head>; a copy in a comment or in <body> doesn't count.
    const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1].replace(/<!--[\s\S]*?-->/g, "") ?? "";
    assert.match(head, /<meta name="robots" content="noindex,\s*nofollow">/);
  });

  test(`${name}: Design concept aside before the header`, () => {
    const aside = html.match(/<aside\b[^>]*\bdata-concept\b[^>]*>([\s\S]*?)<\/aside>/);
    assert.ok(aside, "no concept <aside>");
    assert.ok(decode(aside[1]).includes(strips[lang]), `strip text for ${lang}`);
    // The element's own position: a [data-concept] rule in an inlined <style> would come first too.
    assert.ok(aside.index! < html.indexOf("<header"), "the strip comes first");
  });

  test(`${name}: footer disclaimer in the page language`, () => {
    const footer = html.match(/<footer\b[\s\S]*?<\/footer>/)?.[0] ?? "";
    // Every one, not only the first: a second disclaimer in another language shows on the page too.
    const ps = [...footer.matchAll(/<p\b[^>]*\bdata-disclaimer\b[^>]*>([\s\S]*?)<\/p>/g)];
    assert.ok(ps.length, "no disclaimer in <footer>");
    for (const p of ps) assert.equal(decode(p[1]).trim(), disclaimers[lang], lang);
  });

  test(`${name}: footer links the public repo, in English, labelled in the page language`, () => {
    const footer = html.match(/<footer\b[\s\S]*?<\/footer>/)?.[0] ?? "";
    const a = footer.match(/<p\b[^>]*\bdata-source\b[^>]*><a href="([^"]+)" hreflang="en">([\s\S]*?)<\/a><\/p>/);
    assert.ok(a, "no source link in <footer>");
    assert.equal(a[1], "https://github.com/Mingz6/feinwerk-auto");
    assert.equal(decode(a[2]).trim(), sources[lang], lang);
  });

  test(`${name}: every root-relative URL is under ${BASE}`, () => {
    const attrs = [...html.matchAll(/\b(?:href|src|action|formaction|poster|content)="([^"]*)"/g)].map((m) => m[1]);
    // The stylesheets the page links count too: Astro leaves a url() to a public/ file without the base.
    // A sheet missing from dist is the link check's to report.
    const sheets = [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)]
      .flatMap((m) => attrValues(m[0], "href"))
      .filter((h: string) => h.startsWith(BASE))
      .map((h: string) => join(DIST, h.slice(BASE.length).split(/[?#]/)[0]))
      .filter((f: string) => existsSync(f));
    const sheetUrls = sheets.flatMap((f: string) => {
      const css = readFileSync(f, "utf8");
      return [...cssUrls(css), ...cssImports(css)];
    });
    const urls = [...attrs, ...srcsetUrls(html), ...cssUrls(html), ...sheetUrls].filter((u) => u.startsWith("/"));
    assert.deepEqual(urls.filter((u) => !u.startsWith(BASE)), []);
  });

  test(`${name}: sample phone and address only`, () => {
    for (const tel of html.matchAll(/href="(?:tel|sms):([^"]+)"/g)) assert.equal(tel[1], "+16045550148");
    // Full-width digits read as digits on screen: NFKC folds them to ASCII.
    for (const n of decode(html).normalize("NFKC").matchAll(PHONE)) assert.equal(n[0].replace(/\D/g, "").slice(-10), "6045550148", n[0]);
    assert.ok(html.includes("88 Sample Way"));
    // Only exact faults fail a page (tests/address-scan.ts): a street address with no postal code in free text is not caught.
    assert.deepEqual(
      postalCodesIn(html),
      [],
      "a postal code: the sample address has none, so any postal code is a real one. Copy that is no postal code: add its line to MUST_PASS in tests/address-scan.test.ts, then fix tests/address-scan.ts",
    );
    // JSON-LD, and each place the site renders its address. The footer is on every page.
    assert.deepEqual(jsonLdFaults(html), [], "JSON-LD with a street other than the sample one, or a postal code");
    const shown = shownAddresses(html);
    assert.ok(shown.some((s) => s.where === FOOTER), `${FOOTER} is missing`);
    assert.deepEqual(shown.filter((s) => streetOf(s.address) !== SAMPLE_STREET), [], "an address the site renders that is not the sample one");
  });
}

// Phase 2a: service pages, the booking contract on every block, and the trademark rules (PLAN.md Demo safety).
const SERVICE_SLUGS = ["bmw-mini", "mercedes-amg", "vw-audi-porsche", "tires", "fleet", "carplay-retrofit", "pre-purchase-inspection"];
const MAKES = ["bmw-mini", "mercedes-amg", "vw-audi-porsche", "other"];
const SERVICES = ["diagnosis", "repair", "maintenance", "transmission", "suspension", "tires", "fleet", "carplay", "inspection"];
const sampleWord: Record<string, string> = { "en-CA": en.sample, "fr-CA": fr.sample, "zh-Hans": zhHans.sample, "zh-HK": zhHk.sample };
const MODEL_BLOCKS: Record<string, number> = { "bmw-mini": 4, "mercedes-amg": 4, "vw-audi-porsche": 4, "carplay-retrofit": 3 };
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

test("all seven service pages are built in all four languages", () => {
  for (const x of ["", "fr/", "zh-hans/", "zh-hk/"]) for (const s of SERVICE_SLUGS) assert.ok(existsSync(join(DIST, x, s, "index.html")), `${x}${s}/`);
});

for (const file of pages.filter((f) => SERVICE_SLUGS.some((s) => relative(DIST, f).replaceAll("\\", "/").replace(/^(fr|zh-hans|zh-hk)\//, "") === `${s}/index.html`))) {
  const name = relative(DIST, file).replaceAll("\\", "/");
  const slug = name.replace(/^(fr|zh-hans|zh-hk)\//, "").split("/")[0];
  const html = readFileSync(file, "utf8");
  const lang = html.match(/<html[^>]*\blang="([^"]+)"/)?.[1] ?? "";

  test(`${name}: every block has a Book button that carries make and service`, () => {
    const starts = [...html.matchAll(/<li\b[^>]*\bdata-block="[^"]+"[^>]*>/g)];
    if (MODEL_BLOCKS[slug]) assert.equal(starts.filter((m) => attr(m[0], "data-block-kind") === "model").length, MODEL_BLOCKS[slug], "model blocks");
    starts.forEach((m, i) => {
      const chunk = html.slice(m.index, starts[i + 1]?.index ?? html.length);
      const a = chunk.match(/<a\b[^>]*\sdata-book[\s>][^>]*>|<a\b[^>]*\sdata-book\b[^>]*>/)?.[0];
      assert.ok(a, `${attr(m[0], "data-block")}: no Book button`);
      const href = decode(attr(a, "href") ?? "");
      assert.ok(href.startsWith(`${BASE}${name.match(/^(fr|zh-hans|zh-hk)\//)?.[0] ?? ""}book/?`), href);
      const q = new URLSearchParams(href.split("?")[1]);
      assert.ok(SERVICES.includes(q.get("service") ?? ""), `service in ${href}`);
      assert.equal(attr(a, "data-book-service"), q.get("service"));
      if (attr(m[0], "data-block-kind") === "model") {
        assert.ok(MAKES.includes(q.get("make") ?? ""), `make in ${href}`);
        assert.equal(attr(a, "data-book-make"), q.get("make"));
        assert.equal(attr(a, "data-book-model"), q.get("model"));
      }
    });
  });

  // The fleet page has no blocks, so the block test above checks nothing there.
  test(`${name}: every Book link on the page carries a known service`, () => {
    const links = [...html.matchAll(/<a\b(?=[^>]*\sdata-book[\s>])[^>]*>/g)].map((m) => m[0]);
    assert.ok(links.length > 0, "no Book link");
    for (const a of links) {
      const href = decode(attr(a, "href") ?? "");
      assert.ok(href.startsWith(`${BASE}${name.match(/^(fr|zh-hans|zh-hk)\//)?.[0] ?? ""}book/?`), href);
      const service = new URLSearchParams(href.split("?")[1]).get("service");
      assert.ok(SERVICES.includes(service ?? ""), `service in ${href}`);
      assert.equal(attr(a, "data-book-service"), service, href);
    }
  });

  test(`${name}: every price is labelled Sample`, () => {
    const prices = [...html.matchAll(/<p\b[^>]*\bdata-sample-price\b[^>]*>([\s\S]*?)<\/p>/g)];
    if (slug !== "fleet") assert.ok(prices.length > 0, "no prices");
    for (const p of prices) assert.ok(decode(p[1]).includes(`>${sampleWord[lang]}<`), "Sample tag");
  });
}

/** PNG, JPEG, GIF, WebP, BMP, ICO, TIFF, JPEG XL, AVIF or HEIC, from the file's first bytes. */
const isImage = (file: string) => {
  const head = readFileSync(file).toString("latin1", 0, 18);
  return (
    /^(\x89PNG|\xff\xd8\xff|GIF8|\x00\x00\x01\x00|II\*\x00|MM\x00\*|\xff\x0a|\x00\x00\x00\x0cJXL )/.test(head) ||
    // A bitmap is "BM" plus a known DIB header size at byte 14, so a text file that starts with "BMW" isn't one.
    /^BM[\s\S]{12}[\x0c\x28\x34\x38\x40\x6c\x7c]\x00\x00\x00/.test(head) ||
    (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") ||
    /^[\s\S]{4}ftyp(avi[fs]|hei[cxms]|hev[cx]|mif1|msf1)/.test(head)
  );
};

test("no maker logo: only the favicon, touch icon and share cards are image files, and inline drawings carry no words or images", () => {
  // By extension and by content: a phone photo saved as .heic, .jfif or with no extension still shows in an <img>.
  const images = walk(DIST)
    .filter((f) => /\.(svgz?|a?png|jpe?g|jfif|pjpeg|webp|avif|gif|ico|bmp|tiff?|heic|heif|jxl)$/i.test(f) || isImage(f))
    .map((f) => relative(DIST, f).replaceAll("\\", "/"));
  // A new image (Ming's photos) gets added here only after a look that badges and plates are blurred.
  // The share cards and touch icon are drawn by scripts/share-cards.mjs: type and line art only.
  assert.deepEqual(images.sort(), ["apple-touch-icon.png", "favicon.svg", "og/en.png", "og/fr.png", "og/zh-hans.png", "og/zh-hk.png"]);
  const maker = /logo|badge|emblem|roundel|crest|bmw|mini|mercedes|benz|amg|audi|porsche|volkswagen|\bvw\b/i;
  for (const file of pages) {
    const html = readFileSync(file, "utf8");
    for (const img of html.matchAll(/<img\b[^>]*>/g)) assert.doesNotMatch(`${attr(img[0], "src")} ${attr(img[0], "alt")}`, maker, `${file}: ${img[0]}`);
    for (const svg of html.matchAll(/<svg\b[^>]*>[\s\S]*?<\/svg>/g)) {
      assert.match(svg[0], /^<svg\b[^>]*aria-hidden="true"/, `${file}: an <svg> that isn't decorative`);
      assert.doesNotMatch(svg[0], /<(image|use|foreignObject)\b/, `${file}: <svg> with an image`);
      // Drawings may number callouts or mark parking ("1", "P"); a word inside an <svg> could be a wordmark.
      // The words inside a <tspan> or <textPath> count too.
      for (const tx of svg[0].matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)) assert.match(tx[1].replace(/<[^>]*>/g, ""), /^\s*[0-9A-Z]{1,2}\s*$/, `${file}: <text>${tx[1]}</text>`);
      assert.doesNotMatch(svg[0].match(/^<svg\b[^>]*>/)![0], maker, `${file}: ${svg[0].slice(0, 80)}`);
    }
  }
});

// An image from elsewhere would dodge the file allowlist above; nothing else on the site loads from another host either.
// Read the way a browser reads it: attribute values decoded, each rel token, @import, and the imports of every module.
// Attributes are found by their own names and url() anywhere in the page, as the link check reads them (scripts/html-read.mjs).
test("no page or stylesheet loads an image, script, font or style from another site", () => {
  // A prefetch, preconnect or prerender reaches the other site too, before anyone clicks.
  const LOADS = new Set(["stylesheet", "preload", "modulepreload", "icon", "apple-touch-icon", "manifest", "prefetch", "preconnect", "dns-prefetch", "prerender"]);
  const css = (code: string) => [...cssUrls(code), ...cssImports(code)];
  // A script loads more than it imports: a tag-manager snippet sets a src, a pixel sets an Image's. So any URL to another
  // host in a script's strings counts. An XML namespace such as http://www.w3.org/2000/svg is a name, never fetched.
  const urlStrings = (code: string) =>
    [...code.matchAll(/["'`]((?:https?:)?\/\/[a-z\d.-]+\.[a-z]{2,}[^"'`\s]*)/gi)].map((m) => m[1]).filter((u) => !/^http:\/\/www\.w3\.org\//.test(u));
  const scriptLoads = (code: string) => [...[...code.matchAll(/\b(?:import|export)\s*(?:[\w$*{}\s,]*?from\s*)?\(?\s*["'`]([^"'`]*)["'`]/g)].map((m) => m[1]), ...urlStrings(code)];
  for (const file of walk(DIST).filter((f) => /\.(html|css|m?js)$/.test(f))) {
    const code = readFileSync(file, "utf8");
    let loads: string[];
    if (file.endsWith(".css")) loads = css(code);
    else if (!file.endsWith(".html")) loads = scriptLoads(code);
    else {
      const rels = (tag: string) => (attr(tag, "rel") ?? "").toLowerCase().split(/\s+/);
      const links = [...code.matchAll(/<link\b[^>]*>/g)].filter((m) => rels(m[0]).some((r) => LOADS.has(r))).flatMap((m) => attrValues(m[0], "href"));
      const styles = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
      const scripts = [...code.matchAll(/<script\b(?![^>]*\bsrc=)(?![^>]*application\/(?:ld\+)?json)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
      const tags = (name: string, attribute: string) => [...code.matchAll(new RegExp(`<${name}(?=[\\s/>])[^>]*>`, "gi"))].flatMap((m) => attrValues(m[0], attribute));
      loads = [
        ...attrValues(code, "src", "poster"),
        ...tags("object", "data"),
        // A <base> on another site sends every relative and root-relative load there.
        ...tags("base", "href"),
        ...srcsetUrls(code),
        // <style> blocks, scripts, style="" and an SVG fill, with url(&quot;...&quot;) decoded to url("...").
        ...cssUrls(decode(code)),
        ...styles.flatMap(cssImports),
        ...scripts.flatMap(scriptLoads),
        ...links,
      ];
    }
    assert.deepEqual(loads.filter((u) => /^(https?:)?\/\//i.test(u)), [], relative(DIST, file));
  }
});

test("no 'authorized' or 'dealer' wording on any page, in any language", () => {
  const words = /\b(authori[sz]ed|authori[sz]ation|dealers?|dealerships?|franchised?)\b|concessionnaire|agréé|autoris|(?<![A-Za-z0-9])4S(?![A-Za-z0-9])|经销|經銷|授权|授權|特约|特約|代理/i;
  for (const file of pages) {
    const raw = readFileSync(file, "utf8");
    const html = raw.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "");
    const visible = decode(html.replace(/<[^>]*>/g, " "));
    // Attribute text a person reads: a placeholder, a button's value, and the model name the Book flow shows (data-book-name).
    const attrs = [...html.matchAll(/\s(?:content|alt|title|aria-label|aria-description|placeholder|value|data-book-name)="([^"]*)"/g)].map((m) => decode(m[1])).join(" ");
    // The page script puts the strings of its JSON blocks on screen (status chip, theme menu).
    const json = [...raw.matchAll(/<script\b[^>]*application\/json[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join(" ");
    // A numeric entity or a soft hyphen splits the word in the source, not on screen.
    const all = `${visible} ${attrs} ${json}`
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
      .replace(/&shy;|[\u00ad\u200b-\u200d\u2060\ufeff]/g, "");
    const hit = all.match(words);
    assert.equal(hit, null, `${relative(DIST, file)}: "${hit?.[0]}"`);
  }
});

test("no page, stylesheet or script embeds an image as a data: URL", () => {
  // A browser sniffs an image from its bytes, so a base64 data: URL with no type, or another type, still shows one.
  for (const file of walk(DIST).filter((f) => /\.(html|css|js)$/.test(f))) assert.doesNotMatch(readFileSync(file, "utf8"), /data:(?:image\/|[^,"'\s)]*;base64,)/i, relative(DIST, file));
});

test("no email address on any page but a reserved example domain: the demo has no mailbox", () => {
  for (const file of pages) {
    const raw = readFileSync(file, "utf8");
    // A mail app decodes a mailto: link, so owner%40gmail.com is an address too.
    const mailtos = attrValues(raw, "href").filter((h: string) => /^mailto:/i.test(h)).map((h: string) => {
      try {
        return decodeURIComponent(h);
      } catch {
        return h;
      }
    });
    const emails = [...`${decode(raw)} ${mailtos.join(" ")}`.matchAll(/[\w.+-]+@([a-z][\w-]*(?:\.[\w-]+)+)/gi)]; // a letter first, so "shop@2x.png" is no address
    assert.deepEqual(emails.filter((m) => !/(^|\.)(example(\.(com|org|net))?|test|invalid)$/i.test(m[1])).map((m) => m[0]), [], relative(DIST, file));
  }
});

// Phase 2b: the booking flow. PLAN.md: page JavaScript under 15 KB gzipped; BC PIPA s.10 and CASL on the form.
const JS_BUDGET = 15 * 1024;
const gz = (s: string | Buffer) => gzipSync(s, { level: 9 }).length;
/** A module and everything it imports, each file once. */
const moduleFiles = (src: string, seen = new Set<string>()): Set<string> => {
  // Pages serves the site under BASE only: a script outside it is a 404, even when dist has a file by that name.
  assert.ok(src.startsWith(BASE), `${src} is outside ${BASE}, a 404 on Pages`);
  const file = join(DIST, src.slice(BASE.length));
  if (seen.has(file)) return seen;
  assert.ok(existsSync(file), `${src} is loaded but not in dist`);
  seen.add(file);
  followImports(readFileSync(file, "utf8"), file, seen);
  return seen;
};
/**
 * Static and dynamic imports in `code` from `file`: relative ones resolve against the file, root-relative ones are already URLs.
 * A lazy chunk counts: the budget is every script a page can load (PLAN.md: under 15 KB per page), not what it runs before a click,
 * and the lazy-import fault in dist-faults.test.ts holds that. The build writes a lazy import with backticks, import(`./x.js`).
 * A worker's script counts too: the build writes new Worker(new URL(`/…/_astro/w-….js`, import.meta.url), …).
 * A template with ${…} in it is a path worked out at run time, which a scan can't follow.
 */
const followImports = (code: string, file: string, seen: Set<string>) => {
  for (const m of code.matchAll(/(?:(?:from|import)\s*\(?|\bnew\s+(?:URL|Worker|SharedWorker)\s*\()\s*(?:\/\*[^*]*\*\/\s*)?["'`]((?:\.{1,2})?\/[^"'`]+\.js)["'`]/g)) {
    if (m[1].includes("${")) continue;
    moduleFiles(m[1].startsWith("/") ? m[1] : join(BASE, relative(DIST, join(file, "..", m[1]))), seen);
  }
};
const pageJs = (html: string, file: string) => {
  const files = new Set<string>();
  let inline = 0;
  for (const m of html.matchAll(/<script\b(?![^>]*\bsrc=)(?![^>]*application\/json)([^>]*)>([\s\S]*?)<\/script>/g)) {
    inline += gz(m[2]);
    // Astro only inlines scripts that import nothing, but a hand-written `is:inline` module can import a chunk.
    // Comments are read as code: an import left in one counts, or fails as missing from dist. Telling a comment
    // from a // inside a string or a regex takes a JavaScript tokenizer, and a guess hid real imports (second review).
    if (/\btype="module"/.test(m[1])) followImports(m[2], file, files);
  }
  for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) moduleFiles(scriptPath(m[1], file), files);
  return inline + [...files].reduce((n, f) => n + gz(readFileSync(f)), 0);
};
const PAGES_ORIGIN = "https://mingz6.github.io";
/** The path a browser asks Pages for when `page` loads a script from `src`: a relative src resolves against the page's own URL. */
const scriptPath = (src: string, page: string) => {
  const url = new URL(src, `${PAGES_ORIGIN}${BASE}${relative(DIST, page)}`);
  assert.equal(url.origin, PAGES_ORIGIN, `${src} is loaded from another site, where the budget can't weigh it`);
  return url.pathname;
};

test(`every page ships under ${JS_BUDGET / 1024} KB of JavaScript, gzipped`, () => {
  const sizes = pages.map((f) => [relative(DIST, f), pageJs(readFileSync(f, "utf8"), f)] as const).sort((a, b) => b[1] - a[1]);
  console.log(`page JavaScript, gzipped: largest ${sizes[0][0]} ${(sizes[0][1] / 1024).toFixed(1)} KB, smallest ${sizes.at(-1)![0]} ${(sizes.at(-1)![1] / 1024).toFixed(1)} KB`);
  for (const [name, size] of sizes) assert.ok(size < JS_BUDGET, `${name}: ${size} bytes`);
});

/** A submit button's formaction or formmethod overrides its form's, so method="dialog" on the form alone keeps nothing on the page. */
const noSubmitOverride = (html: string) => {
  assert.doesNotMatch(html, /\sformaction=/i, "a formaction sends the form somewhere");
  for (const m of html.matchAll(/\sformmethod="([^"]*)"/gi)) assert.equal(m[1].toLowerCase(), "dialog", "a formmethod other than dialog submits the form");
};
const consentWord: Record<string, string> = { "en-CA": "unsubscribe", "fr-CA": "désabonner", "zh-Hans": "退订", "zh-HK": "取消訂閱" };
for (const file of pages) {
  const name = relative(DIST, file).replaceAll("\\", "/");
  const html = readFileSync(file, "utf8");
  const lang = html.match(/<html[^>]*\blang="([^"]+)"/)?.[1] ?? "";
  const isBook = /^((fr|zh-hans|zh-hk)\/)?book\/index\.html$/.test(name);

  test(`${name}: one booking flow, ${isBook ? "inline on the page" : "in the sheet"}`, () => {
    assert.equal([...html.matchAll(/data-book-flow/g)].length, 1);
    assert.equal(html.includes("data-book-sheet"), !isBook);
    if (isBook) assert.match(html, /<dialog\b[^>]*class="book-inline"[^>]*\bopen\b/);
    assert.match(html, /<form\b[^>]*method="dialog"[^>]*data-book-form/, "the form can't submit anywhere");
    assert.doesNotMatch(html.match(/<form\b[^>]*data-book-form[^>]*>/)![0], /\saction=/);
    noSubmitOverride(html);
  });

  test(`${name}: reminders box unticked, with identity, contact and unsubscribe (CASL); privacy purpose and contact (PIPA s.10)`, () => {
    // Every box by that name, and the attributes in any case, as a browser reads them.
    const boxes = [...html.matchAll(/<input\b[^>]*name="reminders"[^>]*>/gi)].map((m) => m[0]);
    assert.equal(boxes.length, 1, "one reminders box");
    assert.doesNotMatch(boxes[0], /\schecked\b/i);
    assert.doesNotMatch(boxes[0], /\srequired\b/i);
    const label = decode(html.match(/<label class="book-consent">([\s\S]*?)<\/label>/)?.[1].replace(/<[^>]*>/g, "") ?? "");
    for (const part of ["Feinwerk Auto", "88 Sample Way", "604-555-0148", consentWord[lang]]) assert.ok(label.includes(part), `${part} in "${label}"`);
    const privacy = decode(html.match(/<p\b[^>]*data-privacy[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "");
    assert.ok(privacy.includes("604-555-0148"), "privacy contact");
    assert.ok(html.indexOf("data-privacy") > html.indexOf('name="email"'), "the privacy line sits under the fields");
  });
}

// Phase 2c: the other pages, the blog and the 404 (PLAN.md Information architecture).
const ENGLISH_19 = [
  "index.html", ...SERVICE_SLUGS.map((s) => `${s}/index.html`), "book/index.html", "contact/index.html", "about/index.html",
  "reviews/index.html", "warranty/index.html", "privacy/index.html", "blog/index.html", "blog/misfire-vacuum-leak/index.html",
  "blog/mercedes-service-a-b/index.html", "blog/bc-winter-tires/index.html", "404.html",
];
const read = (p: string) => readFileSync(join(DIST, p), "utf8");
const text = (html: string) => decode(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ");

test("all 19 English pages in PLAN.md's table are built, each in four languages but the 404", () => {
  assert.equal(ENGLISH_19.length, 19);
  for (const p of ENGLISH_19) assert.ok(existsSync(join(DIST, p)), p);
  for (const p of ENGLISH_19.filter((p) => p !== "404.html")) for (const x of ["fr/", "zh-hans/", "zh-hk/"]) assert.ok(existsSync(join(DIST, x, p)), x + p);
});

test("every HTML pattern compiles under the v flag browsers use, and phone and email reject what the provider rejects", () => {
  const patterns = new Set(pages.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\spattern="([^"]+)"/g)].map((m) => decode(m[1]))));
  assert.ok(patterns.size >= 2);
  for (const p of patterns) new RegExp(`^(?:${p})$`, "v");
  const html = read("book/index.html");
  const re = (name: string) => new RegExp(`^(?:${decode(html.match(new RegExp(`name="${name}"[^>]*\\spattern="([^"]+)"`))![1])})$`, "v");
  const phone = re("phone");
  for (const ok of ["604-555-0148", "(604) 555-0148", "+1 604 555 0148", "604.555.0148"]) assert.ok(phone.test(ok), ok);
  for (const bad of ["123", "555-01", "call me", "((((((("]) assert.ok(!phone.test(bad), bad);
  const email = re("email");
  assert.ok(email.test("a@b.co"));
  for (const bad of ["a@b", "a b@c.d", "@b.co"]) assert.ok(!email.test(bad), bad);
});

test("the sample rating is the mean of the sample reviews", () => {
  const site = JSON.parse(readFileSync("src/data/site.json", "utf8"));
  const mean = site.sample.reviews.reduce((s: number, r: { rating: number }) => s + r.rating, 0) / site.sample.reviews.length;
  assert.equal(Math.round(mean * 10) / 10, site.sample.rating);
});

for (const x of ["", "fr/", "zh-hans/", "zh-hk/"]) {
  const lang = read(`${x}index.html`).match(/<html[^>]*\blang="([^"]+)"/)![1];

  test(`${x}reviews/: every review is labelled Sample on screen and in code`, () => {
    const html = read(`${x}reviews/index.html`);
    const items = [...html.matchAll(/<li\b[^>]*data-sample-review[^>]*>([\s\S]*?)<\/li>/g)];
    assert.equal(items.length, 6);
    for (const m of items) assert.ok(text(m[1]).includes(sampleWord[lang]), "Sample tag");
    assert.match(html, /<ul\b[^>]*\bdata-sample\b/);
  });

  test(`${x}privacy/: PIPA s.3 scope and s.10 purposes and contact`, () => {
    const html = read(`${x}privacy/index.html`);
    for (const s of ["s3", "s10", "s10-contact"]) assert.match(html, new RegExp(`data-pipa="${s}"`), s);
    const officer = text(html.match(/data-pipa="s10-contact"[\s\S]*?<\/section>/)![0]);
    assert.ok(officer.includes("604-555-0148") && officer.includes("88 Sample Way"), "privacy officer contact");
    const purposes = html.match(/data-pipa="s10"[\s\S]*?<\/section>/)![0];
    assert.equal([...purposes.matchAll(/<li>/g)].length, 4, "the four purposes");
  });

  test(`${x}book/ and contact/: the privacy line links to the privacy page`, () => {
    for (const p of ["book", "contact"]) {
      const line = read(`${x}${p}/index.html`).match(/<p\b[^>]*data-privacy[^>]*>[\s\S]*?<\/p>/)![0];
      assert.ok(line.includes(`href="${BASE}${x}privacy/"`), p);
    }
  });

  test(`${x}contact/: the quote form can't send anything`, () => {
    const form = read(`${x}contact/index.html`).match(/<form\b[^>]*data-contact-form[^>]*>/)![0];
    assert.match(form, /method="dialog"/);
    assert.doesNotMatch(form, /\saction=/);
    noSubmitOverride(read(`${x}contact/index.html`));
  });

  test(`${x}blog/: three posts, each linked`, () => {
    const html = read(`${x}blog/index.html`);
    for (const s of ["misfire-vacuum-leak", "mercedes-service-a-b", "bc-winter-tires"]) assert.ok(html.includes(`href="${BASE}${x}blog/${s}/"`), s);
  });

  // Phases 3a to 3c translated every post, so no page shows the English body or the fallback note.
  test(`${x}blog posts: own body, no fallback note`, () => {
    for (const s of ["misfire-vacuum-leak", "mercedes-service-a-b", "bc-winter-tires"]) {
      const html = read(`${x}blog/${s}/index.html`);
      assert.ok(!html.includes("data-post-fallback"), s);
      assert.match(html, /<div class="post-body">/, s);
    }
  });
}

test("the 3 posts: a diagnosis story, a Mercedes A/B explainer, a BC winter tire guide with 1 Oct to 30 Apr", () => {
  const body = (s: string) => text(read(`blog/${s}/index.html`).match(/<div class="post-body"[\s\S]*?<div class="card post-cta">/)![0]);
  const misfire = body("misfire-vacuum-leak");
  for (const w of ["fuel trim", "smoke test", "misfire"]) assert.ok(misfire.toLowerCase().includes(w), w);
  const ab = body("mercedes-service-a-b");
  for (const w of ["Service A", "Service B", "Brake fluid", "Cabin air filter"]) assert.ok(ab.includes(w), w);
  const tires = body("bc-winter-tires");
  for (const w of ["1 October to 30 April", "3.5 mm", "M+S", "mountain and snowflake"]) assert.ok(tires.includes(w), w);
});

test("the 3 French posts carry their key terms in Canadian French, with no-break spaces", () => {
  const NB = "\u00a0";
  // text() folds every \s, no-break spaces included, so this one keeps them.
  const keepNb = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/[ \t\r\n]+/g, " ").replaceAll("\u2019", "'");
  const body = (s: string) => keepNb(read(`fr/blog/${s}/index.html`).match(/<div class="post-body"[\s\S]*?<div class="card post-cta">/)![0]);
  const misfire = body("misfire-vacuum-leak");
  for (const w of ["corrections de carburant", "test de fumée", "raté d'allumage", `2${NB}500${NB}tr/min`, `+18${NB}%`, "main-d'œuvre"]) assert.ok(misfire.includes(w), w);
  const ab = body("mercedes-service-a-b");
  for (const w of ["Service A", "Service B", "liquide de frein", "filtre à air de l'habitacle", `16${NB}000${NB}km`]) assert.ok(ab.includes(w), w);
  const tires = body("bc-winter-tires");
  for (const w of ["1er octobre au 30 avril", `3,5${NB}mm`, "M+S", "montagne et du flocon de neige", "pneus d'hiver", `7${NB}°C`]) assert.ok(tires.includes(w), w);
  for (const t of [misfire, ab, tires]) assert.doesNotMatch(t, / [:%»]|« |\d \d{3}\b/, "a breakable space in French typography");
});

test("the 3 简体中文 posts carry their key terms, with Chinese punctuation and the Chinese reading time", () => {
  const page = (s: string) => read(`zh-hans/blog/${s}/index.html`);
  const body = (s: string) => text(page(s).match(/<div class="post-body"[\s\S]*?<div class="card post-cta">/)![0]);
  const misfire = body("misfire-vacuum-leak");
  for (const w of ["燃油修正", "烟雾测试", "缺火", "+18%", "2,500 转"]) assert.ok(misfire.includes(w), w);
  const ab = body("mercedes-service-a-b");
  for (const w of ["Service A", "Service B", "刹车油", "空调滤清器", "16,000 公里", "MB 229.5"]) assert.ok(ab.includes(w), w);
  const tires = body("bc-winter-tires");
  for (const w of ["10 月 1 日至 4 月 30 日", "3.5 毫米", "M+S", "三峰山雪花标志", "冬季轮胎", "7 °C"]) assert.ok(tires.includes(w), w);
  for (const t of [misfire, ab, tires]) assert.doesNotMatch(t, /\p{Script=Han}[,.:;?!()]|[,:;?!(]\p{Script=Han}/u, "half-width punctuation next to Chinese");
  // About 900 characters each: 2 minutes at 400 a minute, not the "1 min" that counting spaces gives.
  for (const s of ["misfire-vacuum-leak", "mercedes-service-a-b", "bc-winter-tires"]) assert.match(text(page(s)), /2 分钟/, s);
});

test("the 3 廣東話 posts are written Cantonese in Traditional characters, with their key terms and reading time", () => {
  const page = (s: string) => read(`zh-hk/blog/${s}/index.html`);
  const body = (s: string) => text(page(s).match(/<div class="post-body"[\s\S]*?<div class="card post-cta">/)![0]);
  const misfire = body("misfire-vacuum-leak");
  for (const w of ["燃油修正", "煙霧測試", "失火", "+18%", "2,500 轉"]) assert.ok(misfire.includes(w), w);
  const ab = body("mercedes-service-a-b");
  for (const w of ["Service A", "Service B", "煞車油", "冷氣隔塵網", "16,000 公里", "MB 229.5"]) assert.ok(ab.includes(w), w);
  const tires = body("bc-winter-tires");
  for (const w of ["10 月 1 日至 4 月 30 日", "3.5 毫米", "M+S", "三峰山雪花標誌", "雪呔", "7 °C"]) assert.ok(tires.includes(w), w);
  for (const t of [misfire, ab, tires]) {
    assert.doesNotMatch(t, /\p{Script=Han}[,.:;?!()]|[,:;?!(]\p{Script=Han}/u, "half-width punctuation next to Chinese");
    for (const w of ["我哋", "嘅", "唔"]) assert.ok(t.includes(w), `written Cantonese: ${w}`);
  }
  for (const s of ["misfire-vacuum-leak", "mercedes-service-a-b", "bc-winter-tires"]) {
    assert.match(page(s), /<html lang="zh-HK"/, s);
    assert.match(text(page(s)), /大約 2 分鐘睇完/, s);
  }
});

// The posts' rules above, on every French and Chinese page, screen-reader text included (docs/decisions.md, French spacing).
// Attribute text counts where a person reads it: aria-label, aria-description, title, alt and placeholder, and the content
// of the metas a share card or a search result shows (PROSE_META). Left out as machine values: every other meta (robots,
// viewport, theme-color, og:url, og:image, og:locale, og:type, twitter:card, any http-equiv such as a CSP), and URLs.
// Text in an element marked with another language (lang="en" on a French page, or on an ancestor) follows its own rules.
const PROSE_META = new Set(["description", "og:title", "og:description", "og:image:alt", "og:site_name", "twitter:title", "twitter:description", "twitter:image:alt"]);
test("French and Chinese punctuation on every page, hidden labels and attribute text included", () => {
  const READ = ["aria-label", "aria-description", "title", "alt", "placeholder"];
  // Comments, scripts and styles go, and each element in another language up to its first closing tag of that name,
  // which is never past the element's own end (a nested one of the same name ends it early, so more is checked, not less).
  const code = (html: string, lang: string) =>
    html
      .replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/g, "")
      .replace(new RegExp(`<([a-z][\\w-]*)\\b[^>]*?\\slang="(?!${lang})[^"]*"[^>]*?(?:\\/>|>(?:[\\s\\S]*?<\\/\\1>)?)`, "gi"), "");
  const noUrls = (t: string) => t.replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'<>]*/gi, "");
  const strip = (html: string) => decode(html.replace(/<[^>]*>/g, ""));
  const attrs = (html: string) =>
    [...html.matchAll(/<([a-z][\w-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/gi)].flatMap(([tag, element]) => {
      const kind = element.toLowerCase() === "meta" ? attrValues(tag, "name", "property")[0] : undefined;
      const read = PROSE_META.has(kind) ? [...READ, "content"] : READ;
      return read.flatMap((a) => attrValues(tag, a).map((text: string) => ({ where: kind && a === "content" ? kind : a, text })));
    });
  const near = (t: string, re: RegExp) => {
    const m = re.exec(t);
    return m && t.slice(Math.max(0, m.index - 24), m.index + 8);
  };
  for (const file of pages) {
    const name = relative(DIST, file).replaceAll("\\", "/");
    const lang = name.startsWith("fr/") ? "fr" : name.startsWith("zh-") ? "zh" : null;
    if (!lang) continue;
    const html = code(readFileSync(file, "utf8"), lang);
    for (const { where, text } of [{ where: "text", text: strip(html) }, ...attrs(html)]) {
      const t = noUrls(text);
      if (lang === "fr") {
        assert.equal(near(t, /[ \t\r\n][:%»]|«[ \t\r\n]/), null, `${name} (${where}): a breakable space in French typography`);
        // An attribute has no markup to glue two words together, so a colon with a letter or digit right after it is
        // notation there (hh:mm, 16:9); in prose a colon is followed by a space. Page text keeps the stricter rule.
        const colon = where === "text" ? /[^\s\u00a0\u202f]:(?!\/\/|\d)/ : /[^\s\u00a0\u202f]:(?![\p{L}\p{N}/])/u;
        assert.equal(near(t, colon), null, `${name} (${where}): a colon with no no-break space before it`);
      }
      if (lang === "zh") assert.equal(near(t, /\p{Script=Han}[,.:;?!()]|[,:;?!(]\p{Script=Han}/u), null, `${name} (${where}): half-width punctuation next to Chinese`);
    }
  }
});

test("every page but the 404 links its 4 language versions and x-default, and each target exists", () => {
  const SITE = "https://mingz6.github.io/feinwerk-auto/";
  const prefixes = { en: "", fr: "fr/", "zh-Hans": "zh-hans/", "zh-HK": "zh-hk/", "x-default": "" } as const;
  for (const file of pages) {
    const name = relative(DIST, file).replaceAll("\\", "/");
    if (name === "404.html") continue;
    const route = name.replace(/^(fr|zh-hans|zh-hk)\//, "").replace(/index\.html$/, "");
    const links = [...read(name).matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(links.map(([l]) => l), Object.keys(prefixes), name);
    for (const [lang, href] of links) {
      assert.equal(href, SITE + prefixes[lang as keyof typeof prefixes] + route, `${name} ${lang}`);
      assert.ok(existsSync(join(DIST, href.slice(SITE.length), "index.html")), `${name} ${lang} → ${href}`);
    }
  }
});

test("404: search box, Call and Book; no canonical, hreflang, og:url or language redirect", () => {
  const html = read("404.html");
  assert.match(html, /<form\b[^>]*role="search"[^>]*>/);
  assert.match(html, /<input\b[^>]*type="search"/);
  assert.match(html, /href="tel:\+16045550148"/);
  assert.ok(html.includes(`href="${BASE}book/"`), "Book");
  assert.doesNotMatch(html, /rel="canonical"|<link\b[^>]*hreflang=|og:url|location\.replace/);
  assert.equal([...html.matchAll(/<li\b[^>]*data-search-item/g)].length, 18 * 4, "index of every page in every language");
});

const pngSize = (file: string) => {
  const b = readFileSync(file);
  assert.equal(b.toString("latin1", 1, 4), "PNG", `${file} is not a PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
const ogFile: Record<string, string> = { "en-CA": "en", "fr-CA": "fr", "zh-Hans": "zh-hans", "zh-HK": "zh-hk" };

test("share and icons: every page has the SVG favicon, the 180x180 touch icon and its language's 1200x630 og:image", () => {
  assert.deepEqual(pngSize(join(DIST, "apple-touch-icon.png")), [180, 180]);
  for (const f of Object.values(ogFile)) assert.deepEqual(pngSize(join(DIST, "og", `${f}.png`)), [1200, 630], f);
  for (const file of pages) {
    const html = readFileSync(file, "utf8");
    const lang = html.match(/<html lang="([^"]+)"/)![1];
    assert.match(html, /<link rel="icon" href="\/feinwerk-auto\/favicon\.svg" type="image\/svg\+xml">/, file);
    assert.match(html, /<link rel="apple-touch-icon" href="\/feinwerk-auto\/apple-touch-icon\.png">/, file);
    const og = html.match(/<meta property="og:image" content="([^"]+)">/)?.[1];
    assert.equal(og, `https://mingz6.github.io/feinwerk-auto/og/${ogFile[lang]}.png`, file);
    assert.match(html, /<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">/, file);
    assert.match(html, /<meta property="og:image:alt" content="[^"]{10,}">/, file);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/, file);
  }
});

// A phone may wrap at an ordinary space. Before "·" or "–" that space must be a no-break one, so the line
// ends "Mercedes-Benz ·" or "8:00 a.m. –" and the next one never starts with the separator.
const breaksBefore = (s: string, sep: string) => new RegExp(`[^\\S\\u00a0]${sep}`).test(s);
const nbsp = (s: string) => decode(s.replace(/&nbsp;|&#160;|&#xa0;/gi, " "));
const inner = (html: string, open: RegExp) => [...html.matchAll(open)].map((m) => nbsp(m[1].replace(/<[^>]*>/g, "")));

test("make names, specs, hours and price ranges never start a phone line with · or –", () => {
  const bad: string[] = [];
  for (const file of pages) {
    const html = readFileSync(file, "utf8");
    const name = relative(DIST, file);
    const labels = [
      ...inner(html, /<label class="choice">[\s\S]*?<span>([\s\S]*?)<\/span>/g),
      ...inner(html, /<span class="tile-title">([\s\S]*?)<\/span>/g),
      ...inner(html, /<p class="svc-spec mono">([\s\S]*?)<\/p>/g),
    ];
    for (const s of labels) if (breaksBefore(s, "·")) bad.push(`${name}: ${s}`);
    const body = nbsp(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "").replace(/<[^>]*>/g, ""));
    // A range: a dash between two times or prices ("8 h – 18 h", "$500 – $800", "上午8:00 – 下午6:00").
    for (const m of body.matchAll(/\S{1,12}[^\S ]+–\s*[$\d上下][^\s<]{0,8}/g)) bad.push(`${name}: ${m[0]}`);
  }
  assert.deepEqual([...new Set(bad)].slice(0, 12), [], `${bad.length} separators can start a line`);
});
