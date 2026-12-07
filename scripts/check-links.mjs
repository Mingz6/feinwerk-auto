// Every internal link, asset and same-page anchor in dist/ must resolve, in all four languages.
// Internal means root-relative under the base path, or an absolute URL on the Pages site.
// Targets are looked up in dist's own file list, not on disk: Pages is case-sensitive and serves nothing outside dist,
// so a wrong-case path or a ../ that climbs out of dist must fail here too, on a Mac as on CI.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const DIST = "dist";
const BASE = "/feinwerk-auto/";
const SITE = /^https?:\/\/mingz6\.github\.io(?=[/?#]|$)/i;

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
// An id inside <!-- --> is no target: a browser never builds that element.
const idsIn = (html) => new Set([...html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const ids = new Map(pages.map((p) => [p, idsIn(readFileSync(p, "utf8"))]));

const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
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
  const refs = [...html.matchAll(/\s(?:xlink:href|href|src|action|formaction|poster)="([^"]+)"/g)].map((m) => m[1]);
  for (const m of html.matchAll(/\ssrcset="([^"]+)"/g)) refs.push(...m[1].split(",").map((c) => c.trim().split(/\s+/)[0]).filter(Boolean));
  for (const m of html.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/g)) refs.push(m[2]);
  for (const m of html.matchAll(/<meta property="og:url" content="([^"]+)"/g)) refs.push(m[1]);
  for (const m of html.matchAll(/<meta http-equiv="refresh" content="\d+\s*;\s*url=([^"]+)"/gi)) refs.push(m[1]);
  for (let ref of refs) {
    if (/^(mailto|tel|sms|data|javascript):/.test(ref)) continue;
    const site = ref.match(SITE);
    if (site) ref = ref.slice(site[0].length) || "/";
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
