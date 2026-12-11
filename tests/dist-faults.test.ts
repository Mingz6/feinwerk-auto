// Each check in dist.test.ts must fail on a copy of dist that carries the fault it guards against.
// Run after `npm run build`. Every fault below got past the checks before they were tightened.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

assert.ok(existsSync("dist"), "dist/ is missing: run `npm run build` first");
const DIST_TEST = join(import.meta.dirname, "dist.test.ts");
const ROOT = mkdtempSync(join(tmpdir(), "feinwerk-faults-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));

type Fault = (dist: string) => void;

/** Copy dist, put the fault in the copy, run the dist tests whose names match `pattern` on it. */
const runWith = (pattern: string, fault: Fault) => {
  const root = mkdtempSync(join(ROOT, "case-"));
  cpSync("dist", join(root, "dist"), { recursive: true });
  fault(join(root, "dist"));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // a run of its own, with its own report, not a child of this one
  const args = ["--test", "--test-reporter=spec", `--test-name-pattern=${pattern}`, DIST_TEST];
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", env });
  return { failed: r.status !== 0, out: r.stdout + r.stderr };
};
/** Replace the first match of `re` in one file of the copy. */
const edit = (dist: string, file: string, re: RegExp, replacement: string) => {
  const path = join(dist, file);
  const html = readFileSync(path, "utf8");
  assert.match(html, re, `${file}: nowhere to put the fault`);
  writeFileSync(path, html.replace(re, replacement));
};
const intoHome = (snippet: string): Fault => (dist) => edit(dist, "index.html", /<main\b[^>]*>/, `$&${snippet}`);
const intoHead = (snippet: string): Fault => (dist) => edit(dist, "index.html", /<\/head>/, `${snippet}$&`);
const lazyChunk: Fault = (dist) => {
  const module = readFileSync(join(dist, "index.html"), "utf8").match(/<script\b[^>]*\bsrc="\/feinwerk-auto\/([^"]+\.js)"/)![1];
  writeFileSync(join(dist, "_astro", "lazy.js"), `export const x = "${randomBytes(24 * 1024).toString("base64")}";`);
  edit(dist, module, /$/, ';import("./lazy.js");');
};
/** Add `code` to the end of the page module, or to the start of the stylesheet. */
const intoAsset = (ext: "js" | "css", code: string): Fault => (dist) => {
  const file = readFileSync(join(dist, "index.html"), "utf8").match(new RegExp(`"/feinwerk-auto/(_astro/[^"]+\\.${ext})"`))![1];
  edit(dist, file, ext === "js" ? /$/ : /^/, ext === "js" ? `;${code}` : code);
};

const HOME = "^index\\.html: ";
const faults: [name: string, pattern: string, fault: Fault][] = [
  ["a maker's name in a <tspan> inside a drawing", "no maker logo", (d) => edit(d, "index.html", /<svg\b[^>]*aria-hidden="true"[^>]*>/, '$&<text x="1" y="1"><tspan>BMW</tspan></text>')],
  ["an image from another site", "from another site", intoHome('<img src="https://cdn.example.com/a.png" alt="">')],
  ["a srcset image from another site", "from another site", intoHome('<img src="/feinwerk-auto/favicon.svg" srcset="https://cdn.example.com/a.png 2x" alt="">')],
  ["a CSS background from another site", "from another site", intoHead("<style>.x{background:url(https://cdn.example.com/a.png)}</style>")],
  ["a style attribute background from another site, its quotes escaped", "from another site", intoHome('<div style="background:url(&quot;https://cdn.example.com/a.png&quot;)"></div>')],
  ["an @import from another site in a <style> block", "from another site", intoHead('<style>@import "https://fonts.example.com/css";</style>')],
  ["an @import from another site in the stylesheet", "from another site", intoAsset("css", "@import 'https://fonts.example.com/css';")],
  ["a 'shortcut icon' from another site", "from another site", intoHead('<link rel="shortcut icon" href="https://cdn.example.com/f.ico">')],
  ["an inline module import from another site", "from another site", intoHead('<script type="module">import "https://cdn.example.com/x.js";</script>')],
  ["an inline module import of a name from another site", "from another site", intoHead('<script type="module">import { a } from "https://cdn.example.com/x.js"; a();</script>')],
  ["a dynamic import from another site in the page module", "from another site", intoAsset("js", 'import("https://cdn.example.com/x.js")')],
  ["a CSS background from another site set by an inline script", "from another site", intoHome('<script>document.body.style.backgroundImage = "url(https://cdn.example.com/a.png)";</script>')],
  ["an image from another site after a stray x=\" in the text", "from another site", intoHome('<p>17" rims x="</p><img src="https://cdn.example.com/a.png" alt="">')],
  ["an image from another site in single quotes, as a Markdown post keeps raw HTML", "from another site", intoHome("<img alt='' src='https://cdn.example.com/a.png'>")],
  ["an image from another site with spaces around the =", "from another site", intoHome('<img alt="" src = "https://cdn.example.com/a.png">')],
  ["a style attribute background from another site, its quotes written as &#34;", "from another site", intoHome('<div style="background:url(&#34;https://cdn.example.com/a.png&#34;)"></div>')],
  ["an image from another site with its scheme written as an entity", "from another site", intoHome('<img src="&#104;ttps://cdn.example.com/a.png" alt="">')],
  ["an @import from another site with no space after the keyword", "from another site", intoHead('<style>@import"https://fonts.example.com/css";</style>')],
  ["a srcset outside the base path", `${HOME}every root-relative URL`, intoHome('<img src="/feinwerk-auto/favicon.svg" srcset="/other-site/a.png 2x" alt="">')],
  ["a formaction outside the base path", `${HOME}every root-relative URL`, intoHome('<form method="dialog"><button formaction="/other-site/">x</button></form>')],
  ["a font URL outside the base path", `${HOME}every root-relative URL`, intoHead('<style>@font-face{font-family:x;src:url("/other-site/f.woff2")}</style>')],
  ["a real-looking phone number in the text", `${HOME}sample phone`, intoHome("<p>Call 604-872-1234</p>")],
  ["a text-message link to a real-looking number", `${HOME}sample phone`, (d) => edit(d, "index.html", /sms:\+16045550148/, "sms:+16048721234")],
  ["a lazy-loaded script that puts a page over the JavaScript budget", "ships under", lazyChunk],
];

test("the untouched copy passes the same checks, so a failure below is the fault's", () => {
  const r = runWith(faults.map(([, p]) => `(?:${p})`).join("|"), () => {});
  assert.ok(!r.failed, r.out.slice(-600));
  assert.match(r.out, /ℹ pass [1-9]/);
});

for (const [name, pattern, fault] of faults) {
  test(`dist.test.ts catches ${name}`, () => {
    const r = runWith(pattern, fault);
    assert.ok(r.failed, `the checks passed with the fault in:\n${r.out.slice(-400)}`);
    assert.match(r.out, /ℹ fail [1-9]/, `failed without a check failing:\n${r.out.slice(-400)}`);
  });
}
