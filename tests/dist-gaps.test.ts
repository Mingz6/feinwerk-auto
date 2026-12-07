// Faults that got past dist.test.ts or the link check before they were tightened (Mini run R248, 2026-12-07).
// Each case copies dist, plants one fault in the copy and expects the check that guards it to fail. Run after `npm run build`.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

assert.ok(existsSync("dist"), "dist/ is missing: run `npm run build` first");
const DIST_TEST = join(import.meta.dirname, "dist.test.ts");
const CHECK_LINKS = join(import.meta.dirname, "..", "scripts", "check-links.mjs");
const ROOT = mkdtempSync(join(tmpdir(), "feinwerk-gaps-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));

type Fault = (dist: string) => void;
const ADDRESS = "^index\\.html: sample phone and address only";
const BUDGET = "^every page ships under";
const DISCLAIMER = "^fr/about/index\\.html: footer disclaimer in the page language";
const LINKS = null;

/** Copy dist, plant the fault, then run the dist tests whose names match `pattern`, or the link check when it is null. */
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
const intoMain = (file: string, snippet: string): Fault => (dist) => edit(dist, file, /<main\b[^>]*>/, `$&${snippet}`);
const beforeBodyEnd = (snippet: string): Fault => (dist) => edit(dist, "index.html", /<\/body>/, `${snippet}$&`);
// Random bytes don't compress: about 24 KB gzipped, over the 15 KB budget on its own.
const bigChunk = (dist: string) => writeFileSync(join(dist, "_astro", "big.js"), `export const blob = "${randomBytes(24_000).toString("base64")}";\n`);

const faults: [name: string, pattern: string | null, fault: Fault][] = [
  ["a real street address in the footer", ADDRESS, (d) => edit(d, "index.html", /<footer\b[^>]*>/, "$&<p>Visit 2150 W Broadway, Vancouver, BC</p>")],
  ["a postal code on the page", ADDRESS, intoMain("index.html", "<p>Vancouver, BC V6K 2E9</p>")],
  ["a French street address", ADDRESS, intoMain("index.html", "<p>1234, rue Main, Vancouver</p>")],
  [
    "a real address in JSON-LD",
    ADDRESS,
    (d) =>
      edit(
        d,
        "index.html",
        /<\/head>/,
        '<script type="application/ld+json">{"@context":"https://schema.org","@type":"AutoRepair","address":{"@type":"PostalAddress","streetAddress":"2150 W Broadway","addressLocality":"Vancouver","postalCode":"V6K 2E9"}}</script>$&',
      ),
  ],
  [
    "an inline module that imports a 24 KB chunk",
    BUDGET,
    (d) => { bigChunk(d); beforeBodyEnd('<script type="module">import "/feinwerk-auto/_astro/big.js";</script>')(d); },
  ],
  [
    "a chunk that imports a 24 KB chunk by its root-relative path",
    BUDGET,
    (d) => {
      bigChunk(d);
      const chunk = readdirSync(join(d, "_astro")).find((f) => f.endsWith(".js") && f !== "big.js");
      assert.ok(chunk, "no script chunk in dist/_astro");
      const path = join(d, "_astro", chunk);
      writeFileSync(path, `import "/feinwerk-auto/_astro/big.js";${readFileSync(path, "utf8")}`);
    },
  ],
  ["an inline module that imports a chunk missing from dist", BUDGET, beforeBodyEnd('<script type="module">import "/feinwerk-auto/_astro/missing.js";</script>')],
  ["a link to the Pages root with no path", LINKS, intoMain("about/index.html", '<a href="https://mingz6.github.io">Home</a>')],
  ["a link to the Pages root with a #main fragment", LINKS, intoMain("about/index.html", '<a href="https://mingz6.github.io#main">Home</a>')],
  ["a video poster missing from dist", LINKS, intoMain("about/index.html", '<video poster="/feinwerk-auto/shop.jpg"></video>')],
  ["an <object> whose data is missing from dist", LINKS, intoMain("about/index.html", '<object data="/feinwerk-auto/missing.svg" type="image/svg+xml"></object>')],
  [
    "a second, English disclaimer in a French footer",
    DISCLAIMER,
    (d) => {
      const english = readFileSync(join(d, "index.html"), "utf8").match(/<p\b[^>]*\bdata-disclaimer\b[^>]*>[\s\S]*?<\/p>/);
      assert.ok(english, "index.html: no disclaimer to copy");
      edit(d, "fr/about/index.html", /<\/footer>/, `${english[0]}$&`);
    },
  ],
];

test("control: an untouched copy of dist passes the address, budget and disclaimer tests and the link check", () => {
  for (const pattern of [ADDRESS, BUDGET, DISCLAIMER, LINKS]) {
    const r = runWith(pattern, () => {});
    assert.ok(!r.failed, `${pattern ?? "link check"}\n${r.out}`);
    if (pattern) assert.match(r.out, /ℹ pass [1-9]/, `${pattern} matched no test`);
  }
});

for (const [name, pattern, fault] of faults) {
  test(`caught: ${name}`, () => {
    const r = runWith(pattern, fault);
    assert.ok(r.failed, `${pattern ?? "link check"} passed with ${name}\n${r.out.slice(-1500)}`);
  });
}
