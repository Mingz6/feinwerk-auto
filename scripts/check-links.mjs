// Every internal link, asset and same-page anchor in dist/ must resolve, in all four languages.
// Internal means root-relative under the base path, or an absolute URL on the Pages site.
// Targets are looked up in dist's own file list, not on disk: Pages is case-sensitive and serves nothing outside dist,
// so a wrong-case path or a ../ that climbs out of dist must fail here too, on a Mac as on CI.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { attrValues, imageSetUrls, unescape } from "./html-read.mjs";

const DIST = "dist";
const BASE = "/feinwerk-auto/";
const HOST = "mingz6.github.io";

const fail = (message) => {
  console.error(`Link check: ${message}`);
  process.exit(1);
};
if (!existsSync(DIST)) fail("dist/ is missing: run `npm run build` first");
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
const files = new Set(walk(DIST));
const pages = [...files].filter((f) => f.endsWith(".html"));
// An empty dist passes every link vacuously; it happens mid-build and after a failed one.
if (!pages.length) fail("dist/ has no HTML pages: run `npm run build` first, or wait for the one running");
// An id inside <!-- --> or a <template> is no target: a browser never puts that element in the page. An id decodes like the href that names it.
const idsIn = (html) => new Set(attrValues(html.replace(/<!--[\s\S]*?-->|<template\b[\s\S]*?<\/template>/gi, ""), "id"));
const ids = new Map(pages.map((p) => [p, idsIn(readFileSync(p, "utf8"))]));

const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};
// A URL on the Pages host is internal, read as a browser reads it: any case, the default port, a backslash for a slash.
// The host with a trailing dot or another port is no address of the site, so it is reported, not skipped as external.
const onPages = (ref) => {
  if (!/^https?:[/\\]{2}/i.test(ref)) return null;
  let url;
  try {
    url = new URL(ref);
  } catch {
    return /^https?:[/\\]{2}mingz6\.github\.io/i.test(ref) ? { problem: "is not a valid URL" } : null;
  }
  if (url.hostname === HOST && !url.port) return { path: url.pathname + url.search + url.hash };
  return url.hostname.replace(/\.$/, "") === HOST ? { problem: `is not on the Pages site: write the host as ${HOST}, with no port and no trailing dot` } : null;
};
const resolve = (rel) => {
  if (rel.split("/").includes("..")) return null; // only an encoded slash (%2F..%2F) leaves one after URL parsing
  for (const c of [rel, join(rel, "index.html"), `${rel}.html`]) {
    const f = join(DIST, c);
    if (files.has(f)) return f;
  }
  return null;
};

const broken = [];
let checked = 0;
/** Check one reference made by `file`, a page or a stylesheet. */
const check = (file, ref) => {
  if (/^(mailto|tel|sms|data|javascript):/.test(ref)) return;
  const site = onPages(ref);
  if (site?.problem) {
    checked++;
    broken.push(`${relative(DIST, file)}: ${ref} ${site.problem}`);
    return;
  }
  if (site) ref = site.path;
  else if (/^[a-z]+:\/\//i.test(ref)) return; // external
  checked++;
  const [pathAndQuery, ...fragment] = ref.split("#");
  const hash = fragment.join("#"); // a browser keeps a second # in the fragment
  const path = pathAndQuery.split("?")[0];
  let target = file;
  if (path) {
    // Dot segments resolve the way a browser resolves them (%2e%2e too), so a ../ can't leave the base and come back.
    const normal = path.startsWith(BASE) ? new URL(path, "https://pages.invalid").pathname : "";
    if (!normal.startsWith(BASE)) {
      broken.push(`${relative(DIST, file)}: ${ref} is not under ${BASE}`);
      return;
    }
    const rel = decode(normal.slice(BASE.length));
    if (rel === null) {
      broken.push(`${relative(DIST, file)}: ${ref} is not valid percent-encoding`);
      return;
    }
    target = resolve(rel);
    if (!target) {
      broken.push(`${relative(DIST, file)}: ${ref} does not resolve`);
      return;
    }
  }
  // Browsers percent-decode the fragment before they look for the id.
  const has = (id) => ids.get(target)?.has(id);
  if (hash && target.endsWith(".html") && !has(hash) && !has(decode(hash))) broken.push(`${relative(DIST, file)}: ${ref} has no #${hash}`);
};

for (const page of pages) {
  const html = readFileSync(page, "utf8");
  // Link attributes by their own names anywhere in the file, as before, read decoded as a browser reads them.
  const refs = attrValues(html, "xlink:href", "href", "src", "action", "formaction", "poster").filter(Boolean);
  // A <base> moves every relative link and every #fragment on the page somewhere else. The site has none, so one is a fault.
  if (/<base\b/i.test(html.replace(/<!--[\s\S]*?-->/g, ""))) {
    checked++;
    broken.push(`${relative(DIST, page)}: has a <base>, which moves every relative link and fragment; the site uses none`);
  }
  // A preload's imagesrcset is read as a srcset is.
  for (const value of attrValues(html, "srcset", "imagesrcset")) refs.push(...value.split(",").map((c) => c.trim().split(/\s+/)[0]).filter(Boolean));
  // <object data> loads its file as src does. Read on <object> only: a custom element may have a data="" of its own.
  for (const m of html.matchAll(/<object(?=[\s/>])[^>]*>/gi)) refs.push(...attrValues(m[0], "data").filter(Boolean));
  // CSS url() anywhere in the file (<style>, a script, style="", an SVG fill), decoded first so url(&quot;…&quot;) reads as url("…").
  for (const m of unescape(html).matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/g)) refs.push(m[2]);
  refs.push(...imageSetUrls(unescape(html)));
  for (const m of html.matchAll(/<meta property="og:url" content="([^"]+)"/g)) refs.push(unescape(m[1]));
  for (const m of html.matchAll(/<meta http-equiv="refresh" content="\d+\s*;\s*url=([^"]+)"/gi)) refs.push(unescape(m[1]));
  for (const ref of refs) check(page, ref);
}

// A stylesheet file loads its url(), its @import and its image-set() strings as a page does. Astro leaves a url() to a
// public/ file as written, without the base, so this is where that 404 shows. A relative one resolves against the sheet.
for (const sheet of [...files].filter((f) => f.endsWith(".css"))) {
  const css = readFileSync(sheet, "utf8");
  const at = new URL(`${BASE}${relative(DIST, sheet).split(sep).join("/")}`, "https://pages.invalid");
  const refs = [...css.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)|@import\s*(["'])([^"']+)\3/g)].map((m) => m[2] ?? m[4]);
  for (const ref of [...refs, ...imageSetUrls(css)]) {
    if (ref.startsWith("#")) continue; // url(#id) points into the page that uses the sheet
    if (/^([a-z][a-z\d+.-]*:|\/)/i.test(ref)) check(sheet, ref);
    else {
      const url = new URL(ref, at);
      check(sheet, url.pathname + url.search + url.hash);
    }
  }
}

if (broken.length) fail(`${broken.length} broken of ${checked}\n${broken.join("\n")}`);
console.log(`Link check: ${checked} internal links across ${pages.length} pages, 0 broken`);
