// Faults planted into a copy of dist, found by Mini run R287 (2026-12-09). Each got past dist.test.ts or the link check
// until those were tightened. Each case copies dist, plants one fault in the copy and expects the check that guards it
// to fail; the "let through" cases at the end are changes that are no fault, which the same checks must pass.
// Run after `npm run build`.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

assert.ok(existsSync("dist"), "dist/ is missing: run `npm run build` first");
const DIST_TEST = join(import.meta.dirname, "dist.test.ts");
const CHECK_LINKS = join(import.meta.dirname, "..", "scripts", "check-links.mjs");
const ROOT = mkdtempSync(join(tmpdir(), "feinwerk-edges-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));

type Fault = (dist: string) => void;
const LINKS = null;
const ROOT_RELATIVE = "^index\\.html: every root-relative URL";
const REMOTE = "^no page or stylesheet loads";
const BOOK_FLOW = "^book/index\\.html: one booking flow";
const CONTACT = "^contact/: the quote form";
const REMINDERS = "^book/index\\.html: reminders box";
const WORDS = "^no 'authorized' or 'dealer'";
const PHONE = "^index\\.html: sample phone and address only";
const EMAIL = "^no email address";
const DATA_URL = "^no page, stylesheet or script embeds an image";

/** Copy dist, plant the fault, then run the dist tests whose names match `pattern`, or the link check when it is null. */
const runWith = (pattern: string | null, fault: Fault) => {
  const root = mkdtempSync(join(ROOT, "case-"));
  // Each copy goes as soon as its case ends: a run stopped with Ctrl-C skips `after` and would leave every copy behind.
  try {
    cpSync("dist", join(root, "dist"), { recursive: true });
    cpSync("src/data", join(root, "src", "data"), { recursive: true });
    fault(join(root, "dist"));
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT; // a run of its own, not a child of this one
    const args = pattern === null ? [CHECK_LINKS] : ["--test", "--test-reporter=spec", `--test-name-pattern=${pattern}`, DIST_TEST];
    const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", env });
    return { failed: r.status !== 0, out: r.stdout + r.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};
const edit = (dist: string, file: string, re: RegExp, replacement: string) => {
  const path = join(dist, file);
  const html = readFileSync(path, "utf8");
  assert.match(html, re, `${file}: nowhere to plant the fault`);
  writeFileSync(path, html.replace(re, replacement));
};
const intoMain = (file: string, snippet: string): Fault => (dist) => edit(dist, file, /<main\b[^>]*>/, `$&${snippet}`);
const intoHead = (snippet: string): Fault => (dist) => edit(dist, "index.html", /<\/head>/, `${snippet}$&`);
/** The site's stylesheet file, as a path under dist. */
const sheet = (dist: string) => {
  const name = readdirSync(join(dist, "_astro")).find((f) => f.endsWith(".css"));
  assert.ok(name, "no stylesheet file in dist/_astro");
  return join(dist, "_astro", name);
};
/** The module index.html loads, as a path under dist. */
const pageModule = (dist: string) => {
  const src = readFileSync(join(dist, "index.html"), "utf8").match(/<script\b[^>]*\bsrc="\/feinwerk-auto\/(_astro\/[^"]+\.js)"/)?.[1];
  assert.ok(src, "index.html loads no module from _astro");
  return src;
};
const intoSheet = (css: string): Fault => (dist) => appendFileSync(sheet(dist), css);
const intoForm = (file: string, form: string, snippet: string): Fault => (dist) => edit(dist, file, new RegExp(`<form\\b[^>]*${form}[^>]*>`), `$&${snippet}`);
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const faults: [name: string, pattern: string | null, fault: Fault][] = [
  // The link check read only HTML pages; the stylesheet Astro writes to _astro/ was never opened.
  ["a stylesheet's url() missing from dist", LINKS, intoSheet("body{background:url(/feinwerk-auto/missing.png)}")],
  // Astro leaves a url() to a public/ file as written, without the base: a 404 on Pages.
  ["a stylesheet's url() to a public file written without the base", LINKS, intoSheet("body{background:url(/shop.jpg)}")],
  ["a stylesheet's url() to a public file written without the base", ROOT_RELATIVE, intoSheet("body{background:url(/shop.jpg)}")],
  ["a stylesheet's relative url() that climbs to a file missing from dist", LINKS, intoSheet("body{background:url(../missing.png)}")],
  ["a stylesheet's @import missing from dist", LINKS, intoSheet('@import "/feinwerk-auto/_astro/missing.css";')],
  ["an image-set() string missing from dist", LINKS, intoMain("index.html", '<div style="background-image:image-set(&quot;/feinwerk-auto/missing.png&quot; 1x)"></div>')],
  ["a preload imagesrcset missing from dist", LINKS, intoHead('<link rel="preload" as="image" imagesrcset="/feinwerk-auto/missing.png 1x">')],
  // A <base> moves every relative link and every #fragment to another address; the site has none.
  ["a <base> that points every relative link at another site", LINKS, intoHead('<base href="https://example.com/">')],
  ["a link to an id that only exists inside a <template>", LINKS, intoMain("index.html", '<template><p id="ghost">g</p></template><a href="#ghost">g</a>')],

  ["a <base> on another site", REMOTE, intoHead('<base href="https://example.com/">')],
  ["a preload imagesrcset from another site", REMOTE, intoHead('<link rel="preload" as="image" imagesrcset="https://cdn.example/a.png 1x">')],
  ["a prefetch from another site", REMOTE, intoHead('<link rel="prefetch" href="https://cdn.example/x.js">')],
  ["a preconnect to another site", REMOTE, intoHead('<link rel="preconnect" href="https://fonts.gstatic.com">')],
  [
    "an inline script that adds a script from another site, as a tag-manager snippet does",
    REMOTE,
    intoHead("<script>(function(){var j=document.createElement('script');j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id=GTM-X';document.head.appendChild(j)})()</script>"),
  ],
  ["the page module sets an image from another site", REMOTE, (d) => edit(d, pageModule(d), /$/, ';new Image().src="//cdn.example/pixel.gif";')],
  ["an image-set() string from another site", REMOTE, intoMain("index.html", '<div style="background-image:image-set(&quot;https://cdn.example/a.png&quot; 1x)"></div>')],
  ["an <object> from another site", REMOTE, intoMain("index.html", '<object data="https://cdn.example/a.svg" type="image/svg+xml"></object>')],

  // A submit button's formmethod and formaction override the form's, so method="dialog" on the form isn't enough.
  ["a book form button that posts to another site", BOOK_FLOW, intoForm("book/index.html", "data-book-form", '<button formmethod="post" formaction="https://collect.example/">Send</button>')],
  ["a book form button that posts the form", BOOK_FLOW, intoForm("book/index.html", "data-book-form", '<button formmethod="post">Send</button>')],
  ["a quote form button that posts to another site", CONTACT, intoForm("contact/index.html", "data-contact-form", '<button formmethod="post" formaction="https://collect.example/">Send</button>')],
  ["the reminders box ticked, with the attribute in capitals", REMINDERS, (d) => edit(d, "book/index.html", /(<input\b[^>]*name="reminders")/, "$1 CHECKED")],
  ["a second, ticked reminders box", REMINDERS, (d) => edit(d, "book/index.html", /<input\b[^>]*name="reminders"[^>]*>/, '$&<input type="checkbox" name="reminders" value="yes" checked>')],

  // Text a person reads that sits in an attribute: a placeholder, a button's value, the model name the Book flow shows.
  ["dealer wording in a placeholder", WORDS, intoMain("index.html", '<input type="search" aria-label="q" placeholder="Authorized BMW dealer">')],
  ["dealer wording in a button's value", WORDS, intoMain("index.html", '<input type="submit" value="Dealer service">')],
  ["dealer wording in the model name the Book flow shows", WORDS, (d) => edit(d, "bmw-mini/index.html", /data-book-name="[^"]*"/, 'data-book-name="Dealer-level service"')],

  ["a real number written with no separators", PHONE, intoMain("index.html", "<p>Call 6048721234</p>")],
  ["a real number written +1 and ten digits", PHONE, intoMain("index.html", "<p>Call +16048721234</p>")],
  ["a real number in a WhatsApp link", PHONE, intoMain("index.html", '<a href="https://wa.me/16048721234">WhatsApp</a>')],
  ["a real number written with en dashes", PHONE, intoMain("index.html", "<p>604–872–1234</p>")],
  ["a real number in full-width digits", PHONE, intoMain("index.html", "<p>６０４-８７２-１２３４</p>")],
  ["a real email address percent-encoded in a mailto link", EMAIL, intoMain("index.html", '<a href="mailto:owner%40gmail.com">m</a>')],
  ["an image as a data: URL with no type", DATA_URL, intoMain("index.html", `<img alt="" src="data:;base64,${PNG}">`)],
  ["an image as a data: URL typed as a download", DATA_URL, intoMain("index.html", `<img alt="" src="data:application/octet-stream;base64,${PNG}">`)],
];

const PATTERNS = [LINKS, ROOT_RELATIVE, REMOTE, BOOK_FLOW, CONTACT, REMINDERS, WORDS, PHONE, EMAIL, DATA_URL];
test("control: an untouched copy of dist passes every check these cases plant into", () => {
  for (const pattern of PATTERNS) {
    const r = runWith(pattern, () => {});
    assert.ok(!r.failed, `${pattern ?? "link check"}\n${r.out.slice(-1500)}`);
    if (pattern) assert.match(r.out, /ℹ pass [1-9]/, `${pattern} matched no test`);
  }
});

for (const [name, pattern, fault] of faults) {
  test(`caught: ${name} (${pattern ?? "link check"})`, () => {
    const r = runWith(pattern, fault);
    assert.ok(r.failed, `${pattern ?? "link check"} passed with ${name}\n${r.out.slice(-1500)}`);
  });
}

// Changes that are no fault: the same checks must still pass with them.
const harmless: [name: string, pattern: string | null, change: Fault][] = [
  ["a stylesheet's relative url() to a font that is in dist", LINKS, (d) => intoSheet(`.x{src:url(fonts/${readdirSync(join(d, "_astro", "fonts"))[0]})}`)(d)],
  ["a stylesheet's url() to a fragment", LINKS, intoSheet(".x{fill:url(#grad)}")],
  ["an image-set() of files in dist", LINKS, (d) => intoMain("index.html", `<div style="background-image:image-set(&quot;/feinwerk-auto/og/en.png&quot; 1x)"></div>`)(d)],
  ["an SVG namespace string in the page module", REMOTE, (d) => edit(d, pageModule(d), /$/, ';document.createElementNS("http://www.w3.org/2000/svg","g");')],
  ["a book form button that closes the dialog", BOOK_FLOW, intoForm("book/index.html", "data-book-form", '<button formmethod="dialog" value="cancel">Cancel</button>')],
  ["the sample number written +1 and ten digits", PHONE, intoMain("index.html", "<p>Call +16045550148</p>")],
  ["a seven-digit order number and a 1200x630 size", PHONE, intoMain("index.html", "<p>Order 8721234, card 1200x630</p>")],
  ["an example.com address percent-encoded in a mailto link", EMAIL, intoMain("index.html", '<a href="mailto:owner%40example.com">m</a>')],
];

for (const [name, pattern, change] of harmless) {
  test(`let through: ${name} (${pattern ?? "link check"})`, () => {
    const r = runWith(pattern, change);
    assert.ok(!r.failed, `${pattern ?? "link check"} failed with ${name}\n${r.out.slice(-1500)}`);
  });
}
