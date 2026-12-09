// Faults planted into a copy of dist, found by Mini run R248, the reviews of its merge (2026-12-07) and the week review of 2026-12-09.
// Most got past dist.test.ts or the link check until those were tightened. The two Pages-root links and the missing
// poster were already caught on main and stay as guards. Each case copies dist, plants one fault in the copy and expects
// the check that guards it to fail; the "let through" cases at the end are changes that are no fault, which the same
// checks must pass. Run after `npm run build`.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

assert.ok(existsSync("dist"), "dist/ is missing: run `npm run build` first");
const DIST_TEST = join(import.meta.dirname, "dist.test.ts");
const CHECK_LINKS = join(import.meta.dirname, "..", "scripts", "check-links.mjs");
const ROOT = mkdtempSync(join(tmpdir(), "feinwerk-gaps-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));

type Fault = (dist: string) => void;
const ADDRESS = "^index\\.html: sample phone and address only";
const ABOUT_ADDRESS = "^about/index\\.html: sample phone and address only";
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
/** The module index.html loads, as a path under dist. */
const pageModule = (dist: string) => {
  const src = readFileSync(join(dist, "index.html"), "utf8").match(/<script\b[^>]*\bsrc="\/feinwerk-auto\/(_astro\/[^"]+\.js)"/)?.[1];
  assert.ok(src, "index.html loads no module from _astro");
  return src;
};

const faults: [name: string, pattern: string | null, fault: Fault][] = [
  // A real address is caught by its postal code, or where the address is exact: JSON-LD and the places the site renders it.
  // A street line with no postal code in free text is not caught (tests/address-scan.ts says why).
  ["a postal code on the page", ADDRESS, intoMain("index.html", "<p>Vancouver, BC V6K 2E9</p>")],
  ["a real address with its postal code in the footer", ADDRESS, (d) => edit(d, "index.html", /<footer\b[^>]*>/, "$&<p>Visit 2150 W Broadway, Vancouver, BC V6K 2E9</p>")],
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
    "a JSON-LD streetAddress with no postal code",
    ADDRESS,
    (d) =>
      edit(
        d,
        "index.html",
        /<\/head>/,
        '<script type="application/ld+json">{"@type":"AutoRepair","address":{"@type":"PostalAddress","streetAddress":"13450 104 Ave","addressLocality":"Surrey"}}</script>$&',
      ),
  ],
  ["the footer's Address row set to a real street", ADDRESS, (d) => edit(d, "index.html", /(<dt>Address<\/dt><dd>)88 Sample Way/, "$113450 104 Ave")],
  ["the Visit block's address set to a real street", ADDRESS, (d) => edit(d, "index.html", /(<h3>Address<\/h3><p>)88 Sample Way/, "$12329 West Mall")],
  ["the About page's address set to a real street", ABOUT_ADDRESS, (d) => edit(d, "about/index.html", /(<h2 id="find-title">[^<]*<\/h2><p>)88 Sample Way/, "$18888 No 3 Rd")],
  [
    "the Visit block's address set to a real street in a Maps link",
    ADDRESS,
    (d) => edit(d, "index.html", /(<h3>Address<\/h3><p>)88 Sample Way, Vancouver, BC/, '$1<a href="https://maps.example/">2329 West Mall, Vancouver, BC</a>'),
  ],
  [
    "the About page's address set to a real street inside a <div>",
    ABOUT_ADDRESS,
    (d) => edit(d, "about/index.html", /(<h2 id="find-title">[^<]*<\/h2>)<p>88 Sample Way[^<]*<\/p>/, "$1<div><p>8888 No 3 Rd, Richmond, BC</p></div>"),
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
      // A build with a lazily loaded chunk has a .js in _astro that no page loads: the fault has to go into one a page does.
      // So it is the module index.html loads, not the first .js in directory order (not alphabetical on Linux).
      writeFileSync(join(d, "_astro", "0-lazy.js"), "export const lazy = 1;\n");
      const path = join(d, pageModule(d));
      writeFileSync(path, `import "/feinwerk-auto/_astro/big.js";${readFileSync(path, "utf8")}`);
    },
  ],
  [
    "an inline module that imports a 24 KB chunk after a URL with a double slash in its path",
    BUDGET,
    (d) => {
      bigChunk(d);
      beforeBodyEnd('<script type="module">const api = "https://api.example.com//v1"; import "/feinwerk-auto/_astro/big.js";</script>')(d);
    },
  ],
  [
    "a page in a folder loads its module by a relative src, which resolves under that folder: a 404 on Pages",
    BUDGET,
    (d) => edit(d, "about/index.html", /(<script\b[^>]*\bsrc=")\/feinwerk-auto\/(_astro\/)/, "$1$2"),
  ],
  ["an inline module that imports a chunk missing from dist", BUDGET, beforeBodyEnd('<script type="module">import "/feinwerk-auto/_astro/missing.js";</script>')],
  [
    "an inline module that imports a real chunk by a root path outside /feinwerk-auto/, a 404 on Pages",
    BUDGET,
    (d) => beforeBodyEnd(`<script type="module">import "/${pageModule(d)}";</script>`)(d),
  ],
  [
    "the page module lazy-loads a 24 KB chunk, written with backticks as the build writes it",
    BUDGET,
    (d) => {
      bigChunk(d);
      edit(d, pageModule(d), /$/, ';if(location.hash==="#heavy")import(`./big.js`);');
    },
  ],
  [
    "the page module starts a 24 KB module worker, written as the build writes it",
    BUDGET,
    (d) => {
      bigChunk(d);
      edit(d, pageModule(d), /$/, ";new Worker(new URL(`/feinwerk-auto/_astro/big.js`,import.meta.url),{type:`module`});");
    },
  ],
  [
    "the page module starts a 24 KB worker by a relative path, with a build hint in a comment",
    BUDGET,
    (d) => {
      bigChunk(d);
      edit(d, pageModule(d), /$/, ';new Worker(/* @vite-ignore */ "./big.js");');
    },
  ],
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

test("control: an untouched copy of dist passes the address tests on two pages, the budget and disclaimer tests and the link check", () => {
  for (const pattern of [ADDRESS, ABOUT_ADDRESS, BUDGET, DISCLAIMER, LINKS]) {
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

// Changes that are no fault: the same checks must still pass with them.
const harmless: [name: string, pattern: string | null, change: Fault][] = [
  ["the page module lazy-loads a chunk by a path worked out at run time", BUDGET, (d) => edit(d, pageModule(d), /$/, ';const n="x";if(location.hash==="#x")import(`./${n}.js`);')],
  // At the site's root a relative src finds the same file a browser does.
  ["index.html loads its module by a relative src", BUDGET, (d) => edit(d, "index.html", /(<script\b[^>]*\bsrc=")\/feinwerk-auto\/(_astro\/)/, "$1$2")],
  [
    "the Visit block's sample address as a Maps link",
    ADDRESS,
    (d) => edit(d, "index.html", /(<h3>Address<\/h3><p>)(88 Sample Way, Vancouver, BC)/, '$1<a href="https://maps.example/">$2</a>'),
  ],
  ["a review quote with its own <footer>", ADDRESS, intoMain("index.html", "<blockquote><p>Quick and honest.</p><footer>Sam K.</footer></blockquote>")],
];

for (const [name, pattern, change] of harmless) {
  test(`let through: ${name}`, () => {
    const r = runWith(pattern, change);
    assert.ok(!r.failed, `${pattern ?? "link check"} failed with ${name}\n${r.out.slice(-1500)}`);
  });
}
