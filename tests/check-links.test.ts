// scripts/check-links.mjs against small made-up sites: what it must catch, and what it must let through.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const SCRIPT = join(import.meta.dirname, "..", "scripts", "check-links.mjs");
const ROOT = mkdtempSync(join(tmpdir(), "feinwerk-links-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));

let n = 0;
/** Write the files (paths from the project root) and run the link check there. */
const check = (files: Record<string, string>) => {
  const root = join(ROOT, String(n++));
  mkdirSync(root);
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  const r = spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: "utf8" });
  return { status: r.status, out: r.stdout + r.stderr };
};
/** A two-page site: the home page holds `body`; /book/ has an element with id "x". */
const site = (body: string, extra: Record<string, string> = {}) =>
  check({ "dist/index.html": body, "dist/book/index.html": '<p id="x">Book</p>', ...extra });

test("a link to a page and an id that exist passes; a missing page fails", () => {
  assert.equal(site('<a href="/feinwerk-auto/book/#x">b</a>').status, 0);
  const r = site('<a href="/feinwerk-auto/nope/">b</a>');
  assert.equal(r.status, 1);
  assert.match(r.out, /index\.html: \/feinwerk-auto\/nope\/ does not resolve/);
});

test("a ../ that climbs out of dist fails, encoded or not, even when the file is there", () => {
  for (const href of ["/feinwerk-auto/../secret.html", "/feinwerk-auto/%2e%2e/secret.html", "/feinwerk-auto/../dist/index.html"]) {
    const r = site(`<a href="${href}">s</a>`, { "secret.html": "<p>outside dist</p>" });
    assert.equal(r.status, 1, href);
    assert.match(r.out, /is not under \/feinwerk-auto\//, href);
  }
  const r = site('<a href="/feinwerk-auto/%2F..%2F..%2Fdist%2Findex.html">s</a>');
  assert.equal(r.status, 1);
  assert.match(r.out, /does not resolve/);
  // A ../ that stays inside dist is what a browser resolves too.
  assert.equal(site('<a href="/feinwerk-auto/fr/../book/">b</a>').status, 0);
});

test("a path in the wrong case fails on every file system, as it 404s on Pages", () => {
  const r = site('<a href="/feinwerk-auto/Book/">b</a>');
  assert.equal(r.status, 1);
  assert.match(r.out, /\/feinwerk-auto\/Book\/ does not resolve/);
});

test("bad percent-encoding is reported against its page, not thrown", () => {
  const r = site('<a href="/feinwerk-auto/%E0%A4%A/">b</a>');
  assert.equal(r.status, 1);
  assert.match(r.out, /index\.html: \/feinwerk-auto\/%E0%A4%A\/ is not valid percent-encoding/);
});

test("an encoded fragment matches the id it decodes to", () => {
  assert.equal(site('<h2 id="café">c</h2><a href="#caf%C3%A9">c</a>').status, 0);
  assert.equal(site('<h2 id="café">c</h2><a href="#cafe">c</a>').status, 1);
});

test("srcset, CSS url(), form action and formaction targets are checked", () => {
  for (const body of [
    '<img alt="" src="/feinwerk-auto/book/" srcset="/feinwerk-auto/a.png 1x, /feinwerk-auto/missing.png 2x">',
    '<style>@font-face{font-family:f;src:url("/feinwerk-auto/_astro/fonts/missing.woff2")}</style>',
    '<form action="/feinwerk-auto/missing/"></form>',
    '<form method="dialog"><button formaction="/feinwerk-auto/missing/">x</button></form>',
  ]) {
    const r = site(body, { "dist/a.png": "png" });
    assert.equal(r.status, 1, body);
    assert.match(r.out, /missing.* does not resolve/, body);
  }
  assert.equal(site('<img alt="" src="/feinwerk-auto/a.png" srcset="/feinwerk-auto/a.png 1x, /feinwerk-auto/a.png 2x">', { "dist/a.png": "png" }).status, 0);
});

test("a Pages URL is internal over http and in any case of the host", () => {
  for (const href of ["http://mingz6.github.io/feinwerk-auto/missing/", "HTTPS://MINGZ6.GITHUB.IO/feinwerk-auto/missing/"]) {
    const r = site(`<a href="${href}">m</a>`);
    assert.equal(r.status, 1, href);
  }
  assert.equal(site('<a href="https://mingz6.github.io/feinwerk-auto/book/#x">b</a>').status, 0);
  assert.equal(site('<a href="https://github.com/Mingz6/feinwerk-auto">repo</a>').status, 0);
});

// A browser drops the default port and reads a backslash as a slash, so these open the Pages site and 404 there.
// A trailing dot or another port is no address of the site at all.
test("a Pages URL written with a port, a backslash or a trailing dot is not skipped as external", () => {
  for (const href of [
    "https://mingz6.github.io:443/feinwerk-auto/nope/",
    "https://mingz6.github.io\\feinwerk-auto\\nope\\",
    "https://mingz6.github.io./feinwerk-auto/nope/",
    "https://mingz6.github.io./feinwerk-auto/book/",
    "https://mingz6.github.io:8443/feinwerk-auto/book/",
    "http://mingz6.github.io:443/feinwerk-auto/book/",
  ]) {
    const r = site(`<a href="${href}">m</a>`);
    assert.equal(r.status, 1, href);
    assert.match(r.out, /broken of/, href);
  }
  for (const href of ["https://mingz6.github.io:443/feinwerk-auto/book/#x", "https://mingz6.github.io\\feinwerk-auto\\book\\#x"]) {
    assert.equal(site(`<a href="${href}">b</a>`).status, 0, href);
  }
  // A host that only starts with the Pages host is another site.
  assert.equal(site('<a href="https://mingz6.github.io.example.com/feinwerk-auto/nope/">e</a>').status, 0);
});

// Inside a double-quoted attribute a serializer writes the quotes of a CSS url() as &quot;; a browser decodes them first.
test("a url() or a link in an attribute is read after its entities are decoded", () => {
  const extra = { "dist/a.png": "png", "dist/o'reilly/index.html": "<p>page</p>" };
  for (const body of ['<div style="background:url(&quot;/feinwerk-auto/a.png&quot;)"></div>', "<div style=\"background:url(&#39;/feinwerk-auto/a.png&#39;)\"></div>", '<a href="/feinwerk-auto/o&#39;reilly/">o</a>']) {
    const r = site(body, extra);
    assert.equal(r.status, 0, `${body}\n${r.out}`);
  }
  const r = site('<div style="background:url(&quot;/feinwerk-auto/missing.png&quot;)"></div>', extra);
  assert.equal(r.status, 1);
  assert.match(r.out, /index\.html: \/feinwerk-auto\/missing\.png does not resolve/);
  const svg = site('<svg aria-hidden="true"><rect fill="url(#nogradient)"></rect></svg>');
  assert.equal(svg.status, 1);
  assert.match(svg.out, /index\.html: #nogradient has no #nogradient/);
});

// An id is an attribute value too: Astro writes & as &amp; and ' as &#39;, so the id and the link to it decode alike.
test("a link to an id written with an entity finds it, as a browser does", () => {
  for (const body of [
    '<p id="parts&amp;labour">p</p><a href="#parts&amp;labour">p</a>',
    '<p id="o&#39;brien">o</p><a href="#o&#39;brien">o</a>',
    "<p id=\"o'brien\">o</p><a href=\"#o&#39;brien\">o</a>",
    '<p id="o&#39;brien">o</p><a href="/feinwerk-auto/#o&#39;brien">o</a>',
    '<p id="o&#39;brien">o</p><a href="https://mingz6.github.io/feinwerk-auto/#o&#39;brien">o</a>',
    '<svg aria-hidden="true"><defs><linearGradient id="a&amp;b"></linearGradient></defs><rect fill="url(#a&amp;b)"></rect></svg>',
  ]) {
    const r = site(body);
    assert.equal(r.status, 0, `${body}\n${r.out}`);
  }
  const r = site('<p id="parts&amp;labour">p</p><a href="#parts-labour">p</a>');
  assert.equal(r.status, 1);
  assert.match(r.out, /#parts-labour has no #parts-labour/);
});

// Decoding attribute values must not read less than the check did before it: links are still found by their own
// names, so a stray `x="` can't swallow one, and url() is still read anywhere in the file, scripts included.
test("a link after a stray x=\" in text or a script, and a url() set from a script, are still checked", () => {
  for (const body of [
    '<p>a 5" b="c</p><a href="/feinwerk-auto/nope/">n</a>',
    "<script>var s = 'x y=\"';</script><a href=\"/feinwerk-auto/nope/\">n</a>",
    "<script>document.body.dataset.x = 'url(/feinwerk-auto/nope.png)';</script>",
  ]) {
    const r = site(body);
    assert.equal(r.status, 1, body);
    assert.match(r.out, /index\.html: \/feinwerk-auto\/nope(\/|\.png) does not resolve/, body);
  }
});

// A ">" inside a quoted attribute value does not end the tag: a browser still loads the <object>'s data after it.
test("an <object> data after an attribute value holding > is still checked", () => {
  for (const body of [
    '<object title="a>b" data="/feinwerk-auto/missing.svg" type="image/svg+xml"></object>',
    "<object title='a>b' data=\"/feinwerk-auto/missing.svg\" type=\"image/svg+xml\"></object>",
    '<object aria-label="x > y" title = "1>0" data="/feinwerk-auto/missing.svg"></object>',
  ]) {
    const r = site(body, { "dist/a.svg": "<svg></svg>" });
    assert.equal(r.status, 1, `${body}\n${r.out}`);
    assert.match(r.out, /index\.html: \/feinwerk-auto\/missing\.svg does not resolve/, body);
  }
  assert.equal(site('<object title="a>b" data="/feinwerk-auto/a.svg"></object>', { "dist/a.svg": "<svg></svg>" }).status, 0);
  // The tag still ends at its own ">": a data="" on the next element is that element's, not the <object>'s.
  assert.equal(site('<object title="a>b" data="/feinwerk-auto/a.svg"></object><x-chart data="/feinwerk-auto/nope/"></x-chart>', { "dist/a.svg": "<svg></svg>" }).status, 0);
});

test("an empty or missing dist fails with the reason, not a pass or a stack trace", () => {
  for (const files of [{ "dist/.keep": "" }, { "dist/_astro/a.js": "" }, { "README.md": "" }] as Record<string, string>[]) {
    const r = check(files);
    assert.equal(r.status, 1, Object.keys(files)[0]);
    assert.match(r.out, /^Link check: dist\/ (has no HTML pages|is missing)/, Object.keys(files)[0]);
  }
});
