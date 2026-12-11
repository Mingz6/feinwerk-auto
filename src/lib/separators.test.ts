import { test } from "node:test";
import assert from "node:assert/strict";
import { bindSeparators, dotted, range } from "./separators.ts";

const NB = "\u00a0";

test("dotted joins the confirmation's parts with a dot that stays on the line it follows", () => {
  assert.equal(dotted("vendredi 11 décembre", `8${NB}h`), `vendredi 11 décembre${NB}· 8${NB}h`);
  assert.equal(dotted("12月11日星期五", "上午8:00"), `12月11日星期五${NB}· 上午8:00`);
  // The make comes from the page, already bound; a typed model may carry its own separator.
  assert.equal(dotted(`VW${NB}· Audi${NB}· Porsche`, "Golf GTI"), `VW${NB}· Audi${NB}· Porsche${NB}· Golf GTI`);
  assert.equal(dotted("BMW · MINI", "330i – 2019"), `BMW${NB}· MINI${NB}· 330i${NB}– 2019`);
  // No model typed: the make stands alone, with no dot after it.
  assert.equal(dotted(`BMW${NB}· MINI`, ""), `BMW${NB}· MINI`);
  assert.equal(dotted("Other European", ""), "Other European");
  assert.equal(dotted(), "");
});

test("bindSeparators and range put a no-break space before · and –, and leave the rest alone", () => {
  assert.equal(bindSeparators("Mercedes-Benz · AMG"), `Mercedes-Benz${NB}· AMG`);
  assert.equal(bindSeparators("8:00 a.m.  –  6:00 p.m."), `8:00 a.m.${NB}–  6:00 p.m.`);
  assert.equal(bindSeparators("2.0 L\n· 2012–2017"), `2.0 L${NB}· 2012–2017`);
  assert.equal(bindSeparators(`Mercedes-Benz${NB}· AMG`), `Mercedes-Benz${NB}· AMG`);
  assert.equal(bindSeparators("2012–2017, self-serve - no dot"), "2012–2017, self-serve - no dot");
  assert.equal(range("8 h", "18 h"), `8 h${NB}– 18 h`);
  assert.equal(range("$500", "$800"), `$500${NB}– $800`);
});
