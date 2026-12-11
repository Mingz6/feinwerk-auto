// PLAN.md's Decisions are settled; docs/decisions.md repeats each one so it can be revisited on its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const plan = readFileSync("PLAN.md", "utf8");
const decisions = readFileSync("docs/decisions.md", "utf8");
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

test("every Decision in PLAN.md is in docs/decisions.md, under From PLAN.md", () => {
  // A mirror line inside <!-- --> is not on the rendered page.
  const fromPlan = (decisions.split("## From PLAN.md")[1]?.split(/\n## /)[0] ?? "").replace(/<!--[\s\S]*?-->/g, "");
  // Every paragraph of PLAN.md's Decisions section with a bold Decision label, so one written another way (the colon
  // inside the bold, no >, a list item, wrapped onto two lines) fails here instead of going unread and unmirrored.
  const section = plan.split(/^## Decisions\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const paragraphs = section
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => /\*\*\s*decision\b/i.test(p));
  const odd = paragraphs.filter((p) => !/^> \*\*Decision\*\*: .+? \*\*Why\*\*: [^\n]+$/.test(p));
  assert.deepEqual(odd, [], "write each Decision on one line as > **Decision**: … **Why**: …");
  const titles = paragraphs.map((p) => norm(p.match(/^> \*\*Decision\*\*: (.+?) \*\*Why\*\*/)![1]));
  assert.equal(titles.length, 5, "PLAN.md's Decisions section");
  const mirrored = [...fromPlan.matchAll(/^- \*\*(.+?)\*\*/gm)].map((m) => norm(m[1]));
  for (const t of titles) assert.ok(mirrored.includes(t), `missing from docs/decisions.md: ${t}`);
});
