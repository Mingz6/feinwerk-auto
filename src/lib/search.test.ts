import { test } from "node:test";
import assert from "node:assert/strict";
import { fold, matches } from "./search.ts";

test("fold drops case and accents", () => {
  assert.equal(fold("Révision Œuvre"), "revision œuvre");
});

test("every query word must match, in any order", () => {
  assert.ok(matches("tire bc", "BC winter tires"));
  assert.ok(matches("  ", "anything"));
  assert.ok(!matches("tire brake", "BC winter tires"));
});

test("accents and Chinese text match as substrings", () => {
  assert.ok(matches("pneus d'hiver", "Pneus d'hiver en C.-B."));
  assert.ok(matches("revision", "Révision Mercedes"));
  assert.ok(matches("冬季", "卑詩省冬季輪胎"));
});

test("what a phone keyboard types matches the page: curly apostrophes and full-width letters", () => {
  // iOS Smart Punctuation (on by default) turns ' into a curly apostrophe; the dictionaries use the straight one.
  assert.ok(matches("pneus d\u2019hiver", "Pneus d'hiver en C.-B.\u00a0: dates et exigences"));
  assert.ok(matches("raté d\u2018allumage", "Le raté d'allumage qui ne venait pas des bobines"));
  assert.ok(matches("wasn\u2019t", "The misfire that wasn't the coils"));
  // A Chinese keyboard in full-width mode types ＢＭＷ and Ｎ２０.
  assert.ok(matches("ＢＭＷ Ｎ２０", "BMW et MINI · N20"));
  assert.ok(!matches("d\u2019été", "Pneus d'hiver"));
});
