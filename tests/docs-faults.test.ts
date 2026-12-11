// tests/docs.test.ts must fail on a copy of PLAN.md and docs/decisions.md that carries the fault it guards against.
// Each fault below passed it before: a sixth Decision in a near-miss format was never read, so never had to be mirrored.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DOCS_TEST = join(import.meta.dirname, "docs.test.ts");
const ROOT = mkdtempSync(join(tmpdir(), "feinwerk-docs-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));
const PLAN = readFileSync("PLAN.md", "utf8");
const DECISIONS = readFileSync("docs/decisions.md", "utf8");

type Files = { plan: string; decisions: string };
type Fault = (files: Files) => Files;

/** Run docs.test.ts on copies of the two files, after `fault` rewrites them. */
const failsWith = (fault: Fault) => {
  const root = mkdtempSync(join(ROOT, "case-"));
  try {
    const { plan, decisions } = fault({ plan: PLAN, decisions: DECISIONS });
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "PLAN.md"), plan);
    writeFileSync(join(root, "docs", "decisions.md"), decisions);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT; // a run of its own, not a child of this one
    return spawnSync(process.execPath, ["--test", DOCS_TEST], { cwd: root, encoding: "utf8", env }).status !== 0;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};
/** Add a paragraph to the end of PLAN.md's Decisions section. */
const addDecision = (text: string): Fault => (f) => {
  assert.match(f.plan, /\n## Assumed, correct me/, "PLAN.md: the heading after Decisions moved");
  return { ...f, plan: f.plan.replace(/\n## Assumed, correct me/, `\n${text}\n\n## Assumed, correct me`) };
};
const ASTRO = /^- \*\*Astro 7 on GitHub Pages, no client framework\.\*\*.*$/m;

test("the untouched copies pass, so a failure below is the fault's", () => {
  assert.equal(failsWith((f) => f), false);
});

const NEW = "a sixth decision nobody mirrored.";
const faults: [name: string, fault: Fault][] = [
  ["a sixth Decision in the house format", addDecision(`> **Decision**: ${NEW} **Why**: x.`)],
  ["a sixth Decision with the colon inside the bold", addDecision(`> **Decision:** ${NEW} **Why:** x.`)],
  ["a sixth Decision with no >", addDecision(`**Decision**: ${NEW} **Why**: x.`)],
  ["a sixth Decision as a list item", addDecision(`- **Decision**: ${NEW} **Why**: x.`)],
  ["a sixth Decision wrapped onto two lines", addDecision(`> **Decision**: ${NEW}\n> **Why**: x.`)],
  ["a sixth decision in lower case", addDecision(`> **decision**: ${NEW} **Why**: x.`)],
  ["a mirror line only inside an HTML comment", (f) => ({ ...f, decisions: f.decisions.replace(ASTRO, "<!--\n$&\n-->") })],
];
for (const [name, fault] of faults) {
  test(`docs.test.ts catches ${name}`, () => assert.equal(failsWith(fault), true));
}

test("prose that says 'decisions' in the section is no Decision", () => {
  assert.equal(failsWith(addDecision("These decisions were settled before Phase 0.")), false);
});
