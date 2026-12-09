// Each fault below got past dist.test.ts or the link check before they were tightened.
// The test copies dist, plants one fault in the copy and expects the check that guards it to fail. Run after `npm run build`.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

assert.ok(existsSync("dist"), "dist/ is missing: run `npm run build` first");
const DIST_TEST = join(import.meta.dirname, "dist.test.ts");
const CHECK_LINKS = join(import.meta.dirname, "..", "scripts", "check-links.mjs");
const ROOT = mkdtempSync(join(tmpdir(), "feinwerk-planted-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));

type Fault = (dist: string) => void;
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** Copy dist, plant the fault, run the dist tests whose names match `pattern`, or the link check when it is null. */
const runWith = (pattern: string | null, fault: Fault) => {
  const root = mkdtempSync(join(ROOT, "case-"));
  // Each copy goes as soon as its case ends: a run stopped with Ctrl-C skips `after` and would leave every copy behind.
  try {
    cpSync("dist", join(root, "dist"), { recursive: true });
    // dist.test.ts reads the sample reviews from src/data.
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
const intoHome = (snippet: string): Fault => (dist) => edit(dist, "index.html", /<main\b[^>]*>/, `$&${snippet}`);
const intoHead = (snippet: string): Fault => (dist) => edit(dist, "index.html", /<\/head>/, `${snippet}$&`);
const photo = (name: string): Fault => (dist) => {
  mkdirSync(join(dist, "photos"));
  copyFileSync(join(dist, "og", "en.png"), join(dist, "photos", name));
  intoHome(`<img src="/feinwerk-auto/photos/${name}" alt="Our shop" width="1200" height="630">`)(dist);
};
const ROBOTS = /<meta name="robots" content="noindex,\s*nofollow">/;
const PUNCT = "French and Chinese punctuation";
const intoMain = (file: string, snippet: string): Fault => (dist) => edit(dist, file, /<main\b[^>]*>/, `$&${snippet}`);
const intoHeadOf = (file: string, snippet: string): Fault => (dist) => edit(dist, file, /<\/head>/, `${snippet}$&`);

const LOGO = "^no maker logo";
const faults: [name: string, pattern: string | null, fault: Fault][] = [
  ["a photo saved as .heic", LOGO, photo("shop.heic")],
  ["a photo saved as .jfif", LOGO, photo("shop.jfif")],
  ["a photo with no extension", LOGO, photo("shop")],
  [
    "a 1x1 bitmap with no extension",
    LOGO,
    (d) => {
      // 14-byte file header, 40-byte DIB header, one 24-bit pixel padded to 4 bytes.
      const bmp = Buffer.alloc(58);
      bmp.write("BM", 0, "latin1");
      bmp.writeUInt32LE(58, 2);
      bmp.writeUInt32LE(54, 10);
      bmp.writeUInt32LE(40, 14);
      bmp.writeInt32LE(1, 18);
      bmp.writeInt32LE(1, 22);
      bmp.writeUInt16LE(1, 26);
      bmp.writeUInt16LE(24, 28);
      writeFileSync(join(d, "shop-bitmap"), bmp);
    },
  ],
  ["an <img> with a data: URL", "data: URL", intoHome(`<img src="data:image/png;base64,${PNG}" alt="" width="64" height="64">`)],
  ["a CSS background with a data: URL", "data: URL", intoHead(`<style>main{background:url(data:image/png;base64,${PNG})}</style>`)],
  ["the robots meta only in a comment", "^index\\.html: noindex", (d) => edit(d, "index.html", ROBOTS, "<!-- $& -->")],
  ["the robots meta in <body>", "^index\\.html: noindex", (d) => { edit(d, "index.html", ROBOTS, ""); intoHome('<meta name="robots" content="noindex, nofollow">')(d); }],
  [
    "the concept strip after the header, with a [data-concept] rule in <head>",
    "^index\\.html: Design concept",
    (d) => {
      const path = join(d, "index.html");
      const html = readFileSync(path, "utf8");
      const aside = html.match(/<aside\b[^>]*\bdata-concept\b[\s\S]*?<\/aside>/)![0];
      writeFileSync(path, html.replace(aside, "").replace("</header>", `</header>${aside}`).replace("</head>", "<style>[data-concept]{position:sticky}</style></head>"));
    },
  ],
  ["the fleet Book link with an unknown service", "^fleet/index\\.html: every Book link", (d) => edit(d, "fleet/index.html", /service=fleet" data-book data-book-service="fleet"/, 'service=oil-change" data-book data-book-service="oil-change"')],
  ["the fleet Book link gone", "^fleet/index\\.html: every Book link", (d) => edit(d, "fleet/index.html", /<a\b[^>]*\sdata-book\b[^>]*>[\s\S]*?<\/a>/, "")],
  ["'dealer' written with a numeric entity", "dealer' wording", intoHome("<p>BMW &#100;ealer service</p>")],
  ["'authorized' split by a soft hyphen", "dealer' wording", intoHome("<p>Authori&shy;zed BMW service</p>")],
  ["'dealer' in the status chip's JSON strings", "dealer' wording", (d) => edit(d, "index.html", /"open":"Open"/, '"open":"Open, authorized dealer"')],
  ["a real email address", "email address", intoHome('<a href="mailto:owner@gmail.com">owner@gmail.com</a>')],
  ["a French aria-label with no space before its colon", PUNCT, intoMain("fr/index.html", '<button type="button" aria-label="Thème: Auto"></button>')],
  ["a Chinese share-card text with half-width brackets", PUNCT, (d) => edit(d, "zh-hans/index.html", /(<meta property="og:image:alt" content=")[^"]*/, "$1温哥华欧洲车维修 (设计概念)")],
  ["a Chinese title with a half-width comma", PUNCT, intoMain("zh-hk/index.html", '<abbr title="設計,概念">x</abbr>')],
  // What the punctuation check leaves out (the cases after the faults) must not hide these.
  ["a French share-card description with no space before its colon", PUNCT, (d) => edit(d, "fr/index.html", /(<meta property="og:description" content=")[^"]*/, "$1Réparation: BMW et MINI")],
  ["a French placeholder with a plain colon in its prose", PUNCT, intoMain("fr/index.html", '<input type="text" aria-label="Modèle" placeholder="Ex.: BMW 328i">')],
  ["a French title on an element marked fr-CA", PUNCT, intoMain("fr/index.html", '<span lang="fr-CA" title="Thème: Auto">x</span>')],
  ["a half-width comma after a URL in Chinese text", PUNCT, intoMain("zh-hans/index.html", "<p>详见 https://例子.com/博客.html ,谢谢</p>")],
  ["a meta refresh to a missing page", null, intoHead('<meta http-equiv="refresh" content="0;url=/feinwerk-auto/nope/">')],
  ["a second # in a fragment", null, (d) => intoHome(`<a href="/feinwerk-auto/#${readFileSync(join(d, "index.html"), "utf8").match(/\sid="([^"]+)"/)![1]}#nope">x</a>`)(d)],
  ["a link to an id that is only inside a comment", null, intoHome('<!-- <p id="ghost"></p> --><a href="#ghost">x</a>')],
  ["a broken xlink:href in a drawing", null, intoHome('<svg aria-hidden="true"><a xlink:href="/feinwerk-auto/nope/"><text>1</text></a></svg>')],
];

test("the untouched copy passes the link check and the checks the faults go after", () => {
  for (const pattern of [null, `${LOGO}|data: URL|noindex|Design concept|every Book link|dealer' wording|email address|${PUNCT}`]) {
    const r = runWith(pattern, () => {});
    assert.equal(r.failed, false, r.out.slice(-1500));
  }
});

// The punctuation check reads text a person reads in the page's language: machine values and another language's text are left out.
const notPunctuation: [name: string, fault: Fault][] = [
  ["a Content-Security-Policy meta on a French page", intoHeadOf("fr/index.html", `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; connect-src https:">`)],
  ["a time placeholder on a French page", intoMain("fr/index.html", '<input type="text" aria-label="Heure" placeholder="hh:mm">')],
  ['an English title on a span marked lang="en" on a French page', intoMain("fr/index.html", '<span lang="en" title="Source code: GitHub">GitHub</span>')],
  ['an English title inside an element marked lang="en" on a French page', intoMain("fr/index.html", '<p lang="en">See the <a href="#main" title="Source code: GitHub">code</a>.</p>')],
  ["a URL with Chinese characters in a meta on a Chinese page", intoHeadOf("zh-hans/index.html", '<meta property="og:see_also" content="https://example.com/博客.html">')],
  ["a URL with Chinese characters in Chinese text", intoMain("zh-hk/index.html", "<p>詳情見 https://例子.com/博客.html</p>")],
];
for (const [name, fault] of notPunctuation) {
  test(`the punctuation check passes ${name}`, () => {
    const r = runWith(PUNCT, fault);
    assert.equal(r.failed, false, r.out.slice(-1500));
  });
}

// The image sniff reads "BM" as a bitmap; a text file that starts with "BMW" is no image.
test("a text file that starts with BMW is not taken for an image", () => {
  const r = runWith(LOGO, (d) => writeFileSync(join(d, "bmw-notes.txt"), "BMW service notes, sample only\n"));
  assert.equal(r.failed, false, r.out.slice(-1500));
});

for (const [name, pattern, fault] of faults) {
  test(`${pattern === null ? "the link check" : "dist.test.ts"} catches ${name}`, () => {
    const r = runWith(pattern, fault);
    assert.ok(r.failed, `passed with ${name}`);
    if (pattern !== null) assert.match(r.out, /^\s*ℹ fail [1-9]/m, "the matching test ran and failed");
  });
}
