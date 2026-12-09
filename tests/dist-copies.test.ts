// The planted-fault files copy dist once per case. A run stopped with Ctrl-C skips their `after`, so each copy must go
// when its case ends, or every copy made so far stays in the temp folder (R287 found 9 copies, 24 MB, after 1.5 seconds).
// Each file runs here in a temp folder of its own, until it has started 3 cases; at no moment may it hold 2 copies.
// Run after `npm run build`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

assert.ok(existsSync("dist"), "dist/ is missing: run `npm run build` first");
const FILES = ["dist-faults.test.ts", "dist-planted.test.ts", "dist-gaps.test.ts", "dist-edges.test.ts"];
const CASES_TO_WATCH = 3;

/** The case folders under each run folder in `tmp`, or none while a folder is being made or deleted. */
const casesIn = (tmp: string) => {
  try {
    return readdirSync(tmp).flatMap((root) => readdirSync(join(tmp, root)).map((c) => join(root, c)));
  } catch {
    return [];
  }
};

for (const file of FILES) {
  test(`${file} holds one copy of dist at a time`, async () => {
    // Its own temp folder, so a run of the same file elsewhere in the suite is never counted or deleted here.
    const tmp = mkdtempSync(join(tmpdir(), "feinwerk-copies-"));
    const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: tmp };
    delete env.NODE_TEST_CONTEXT;
    const child = spawn(process.execPath, ["--test", join(import.meta.dirname, file)], { env, stdio: "ignore", detached: true });
    const seen = new Set<string>();
    let most = 0;
    try {
      await new Promise<void>((done) => {
        const poll = setInterval(() => {
          const cases = casesIn(tmp);
          for (const c of cases) seen.add(c);
          most = Math.max(most, cases.length);
          if (seen.size >= CASES_TO_WATCH || child.exitCode !== null) {
            clearInterval(poll);
            done();
          }
        }, 10);
      });
    } finally {
      // The whole process group: the file's own runner and the dist test it spawned, not only `node --test`.
      if (child.exitCode === null) process.kill(-child.pid!, "SIGKILL");
      rmSync(tmp, { recursive: true, force: true });
    }
    assert.ok(seen.size >= 2, `saw ${seen.size} case copies: the watch ended before ${file} got going`);
    assert.equal(most, 1, `${file} held ${most} copies of dist at once; a Ctrl-C leaves them all behind`);
  });
}
