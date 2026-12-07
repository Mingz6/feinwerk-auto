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
  cpSync("dist", join(root, "dist"), { recursive: true });
  // dist.test.ts reads the sample reviews from src/data.
  cpSync("src/data", join(root, "src", "data"), { recursive: true });
  fault(join(root, "dist"));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // a run of its own, not a child of this one
  const args = pattern === null ? [CHECK_LINKS] : ["--test", "--test-reporter=spec", `--test-name-pattern=${pattern}`, DIST_TEST];
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", env });
  return { failed: r.status !== 0, out: r.stdout + r.stderr };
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
