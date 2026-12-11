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

test("an empty or missing dist fails with the reason, not a pass or a stack trace", () => {
  for (const files of [{ "dist/.keep": "" }, { "dist/_astro/a.js": "" }, { "README.md": "" }] as Record<string, string>[]) {
    const r = check(files);
    assert.equal(r.status, 1, Object.keys(files)[0]);
    assert.match(r.out, /^Link check: dist\/ (has no HTML pages|is missing)/, Object.keys(files)[0]);
  }
});

// A Markdown post keeps raw HTML as written: <img alt='' src='…'> and href = "…" reach dist unchanged, and a browser loads them.
test("a link in single quotes or with spaces around the = is checked, and an id in single quotes is a target", () => {
  for (const body of [
    "<a href='/feinwerk-auto/nope/'>n</a>",
    '<a href = "/feinwerk-auto/nope/">n</a>',
    "<img alt='' src='/feinwerk-auto/nope.png'>",
    "<img alt=\"\" src=\"/feinwerk-auto/a.png\" srcset = '/feinwerk-auto/nope.png 2x'>",
  ]) {
    const r = site(body, { "dist/a.png": "png" });
    assert.equal(r.status, 1, body);
    assert.match(r.out, /index\.html: \/feinwerk-auto\/nope(\/|\.png) does not resolve/, body);
  }
  for (const body of ["<a href='/feinwerk-auto/book/#x'>b</a>", "<p id='y'>y</p><a href='#y'>y</a>", '<p id = "y">y</p><a href="#y">y</a>']) {
    assert.equal(site(body).status, 0, body);
  }
});

// The HTML spec reads a refresh's content loosely: a fraction, a comma, no "url=", spaces, quotes. Attributes come in any order.
test("a refresh or og:url meta is read in any attribute order and in every form a browser follows", () => {
  for (const meta of [
    '<meta content="0;url=/feinwerk-auto/nope/" http-equiv="refresh">',
    '<meta http-equiv="Refresh" content="0.5;url=/feinwerk-auto/nope/">',
    '<meta http-equiv="refresh" content="0, url=/feinwerk-auto/nope/">',
    '<meta http-equiv="refresh" content="0; /feinwerk-auto/nope/">',
    '<meta http-equiv="refresh" content="1; URL = /feinwerk-auto/nope/">',
    '<meta http-equiv="refresh" content="0; url=&quot;/feinwerk-auto/nope/&quot;">',
    '<meta content="https://mingz6.github.io/feinwerk-auto/nope/" property="og:url">',
    '<meta property="og:url" data-x="1" content="https://mingz6.github.io/feinwerk-auto/nope/">',
  ]) {
    const r = site(meta);
    assert.equal(r.status, 1, meta);
    assert.match(r.out, /\/feinwerk-auto\/nope\/ does not resolve/, meta);
  }
  for (const meta of [
    "<meta http-equiv=\"refresh\" content=\"0; url='/feinwerk-auto/book/'\">",
    '<meta http-equiv="refresh" content="5">',
    '<meta http-equiv="refresh" content="x; url=/feinwerk-auto/nope/">',
    '<meta property="og:url" content="https://mingz6.github.io/feinwerk-auto/book/">',
  ]) {
    assert.equal(site(meta).status, 0, meta);
  }
});

// Faults the link check still lets through. Each fails here until the check reads it; the run stays green while they are todo.
// Unquoted values, <img/src> and an empty src fail html-validate in CI instead (attr-quotes, parser-error, attribute-allowed-values).
test("let through: an id that is only text, a script string, a textarea or an attribute; a module import; a JSON-LD url; a twitter:image; a sprite id", { todo: "not read by scripts/check-links.mjs yet" }, () => {
  for (const [body, extra] of [
    ['<p>Write id="ghost" on it</p><a href="#ghost">g</a>', {}],
    ["<script>var t = '<p id=\"ghost\">';</script><a href=\"#ghost\">g</a>", {}],
    ['<textarea> id="ghost"</textarea><a href="#ghost">g</a>', {}],
    ["<p title=' id=\"ghost\"'>t</p><a href=\"#ghost\">g</a>", {}],
    ['<script type="module">import "/feinwerk-auto/_astro/nope.js";</script>', {}],
    ['<script type="application/ld+json">{"url":"https://mingz6.github.io/feinwerk-auto/nope/"}</script>', {}],
    ['<meta name="twitter:image" content="https://mingz6.github.io/feinwerk-auto/og/nope.png">', {}],
    ['<svg aria-hidden="true"><use href="/feinwerk-auto/a.svg#nope"></use></svg>', { "dist/a.svg": '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="yes"></symbol></svg>' }],
  ] as [string, Record<string, string>][]) {
    assert.equal(site(body, extra).status, 1, body);
  }
});
