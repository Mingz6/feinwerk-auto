// Every internal link, asset and same-page anchor in dist/ must resolve, in all four languages.
// Internal means root-relative under the base path, or an absolute URL on the Pages site.
// Targets are looked up in dist's own file list, not on disk: Pages is case-sensitive and serves nothing outside dist,
// so a wrong-case path or a ../ that climbs out of dist must fail here too, on a Mac as on CI.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { attrValues } from "./html-read.mjs";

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
// An id inside <!-- --> is no target: a browser never builds that element. An id decodes like the href that names it.
const idsIn = (html) => new Set(attrValues(html.replace(/<!--[\s\S]*?-->/g, ""), "id"));
const ids = new Map(pages.map((p) => [p, idsIn(readFileSync(p, "utf8"))]));

const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};
// An attribute value the way a browser reads it: &quot;, &#39; and the like decoded.
const ENTITIES = { quot: '"', apos: "'", amp: "&", lt: "<", gt: ">" };
const unescape = (s) =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (m, dec, hex, name) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : m;
    const c = dec ? Number(dec) : parseInt(hex, 16);
    return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
  });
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
for (const page of pages) {
  const html = readFileSync(page, "utf8");
  const attrs = [...html.matchAll(/\s([\w:-]+)="([^"]*)"/g)].map((m) => [m[1].toLowerCase(), unescape(m[2])]);
  const refs = attrs.filter(([name, value]) => value && /^(?:xlink:href|href|src|action|formaction|poster)$/.test(name)).map(([, value]) => value);
  for (const [name, value] of attrs) if (name === "srcset") refs.push(...value.split(",").map((c) => c.trim().split(/\s+/)[0]).filter(Boolean));
  // CSS url(): <style> blocks as written, attribute values (style="", an SVG fill) after decoding.
  const css = [...[...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]), ...attrs.map(([, value]) => value)];
  for (const c of css) for (const m of c.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/g)) refs.push(m[2]);
  for (const m of html.matchAll(/<meta property="og:url" content="([^"]+)"/g)) refs.push(unescape(m[1]));
  for (const m of html.matchAll(/<meta http-equiv="refresh" content="\d+\s*;\s*url=([^"]+)"/gi)) refs.push(unescape(m[1]));
  for (let ref of refs) {
    if (/^(mailto|tel|sms|data|javascript):/.test(ref)) continue;
    const site = onPages(ref);
    if (site?.problem) {
      checked++;
      broken.push(`${relative(DIST, page)}: ${ref} ${site.problem}`);
      continue;
    }
    if (site) ref = site.path;
    else if (/^[a-z]+:\/\//i.test(ref)) continue; // external
    checked++;
    const [pathAndQuery, ...fragment] = ref.split("#");
    const hash = fragment.join("#"); // a browser keeps a second # in the fragment
    const path = pathAndQuery.split("?")[0];
    let target = page;
    if (path) {
      // Dot segments resolve the way a browser resolves them (%2e%2e too), so a ../ can't leave the base and come back.
      const normal = path.startsWith(BASE) ? new URL(path, "https://pages.invalid").pathname : "";
      if (!normal.startsWith(BASE)) {
        broken.push(`${relative(DIST, page)}: ${ref} is not under ${BASE}`);
        continue;
      }
      const rel = decode(normal.slice(BASE.length));
      if (rel === null) {
        broken.push(`${relative(DIST, page)}: ${ref} is not valid percent-encoding`);
        continue;
      }
      target = resolve(rel);
      if (!target) {
        broken.push(`${relative(DIST, page)}: ${ref} does not resolve`);
        continue;
      }
    }
    // Browsers percent-decode the fragment before they look for the id.
    const has = (id) => ids.get(target)?.has(id);
    if (hash && target.endsWith(".html") && !has(hash) && !has(decode(hash))) broken.push(`${relative(DIST, page)}: ${ref} has no #${hash}`);
  }
}

if (broken.length) fail(`${broken.length} broken of ${checked}\n${broken.join("\n")}`);
console.log(`Link check: ${checked} internal links across ${pages.length} pages, 0 broken`);
