/* =====================================================================
   The deck. Its faces are one picture, and js/cards.js says which cell of it
   is which card — so the mistake to be afraid of is not a card that looks
   wrong but one that looks right and is a different card.
   ===================================================================== */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const read = (p) => readFileSync(new URL("../public/" + p, import.meta.url), "utf8");
const css = read("css/cards.css");
const require = createRequire(import.meta.url);
const Bura = require("../public/js/bura.js"), Joker = require("../public/js/joker.js");

function deckOf(game) {
  const doc = { createElement: () => {
    const v = {}, a = {};
    return { className: "", dataset: {}, vars: v, attrs: a,
      style: { setProperty: (k, x) => { v[k] = x; } }, setAttribute: (k, x) => { a[k] = x; } };
  } };
  const window = {};
  vm.runInNewContext(read("js/cards.js"), { window, document: doc });
  return window.Cards.deck(game);
}
const at = (el) => [Math.round(parseFloat(el.vars["--cx"]) / 10), Math.round(parseFloat(el.vars["--cy"]) * 3 / 100)];
const ORDER = ["6", "7", "8", "9", "10", "J", "Q", "K", "A"];     // as tools/cards.html draws them

test("every card in both games is the card it says it is", () => {
  /* ბურა ranks an ათიანი above a king and ჯოკერი ranks it below a knave, so the
     same number is two different cards. */
  for (const [name, game] of [["ბურა", Bura], ["ჯოკერი", Joker]]) {
    const { cardEl } = deckOf(game);
    const used = new Set();
    for (let s = 0; s < 4; s++) for (let r = 0; r < game.RANKS.length; r++) {
      const el = cardEl([s, r]);
      const [col, row] = at(el);
      assert.equal(ORDER[col], String(game.RANKS[r]), `${name}: ${game.RANKS[r]}`);
      assert.equal(row, s, `${name}: the suit of ${game.RANKS[r]}`);
      assert.equal(el.attrs["aria-label"], game.RANKS[r] + game.SUITS[s]);
      used.add(col + ":" + row);
    }
    assert.equal(used.size, 4 * game.RANKS.length, name + " draws two cards the same");
  }
});

test("the suits are drawn in the order the engines count them", () => {
  assert.deepEqual([...Bura.SUITS].join(""), [...Joker.SUITS].join(""));
  const sheet = readFileSync(new URL("../tools/cards.html", import.meta.url), "utf8");
  assert.ok(sheet.includes("♠") || /spade/i.test(sheet), "the sheet names its suits");
  assert.equal([...Bura.SUITS].join("").replace(/\uFE0E|\uFE0F/g, ""), "♠♥♦♣");
});

test("the two jokers are two cards, and neither of them is a six", () => {
  const { cardEl } = deckOf(Joker);
  const a = cardEl([Joker.JOKER, 0]), b = cardEl([Joker.JOKER, 1]);
  assert.deepEqual(at(a), [10, 0]);
  assert.deepEqual(at(b), [10, 1]);
  assert.match(a.className, /jokerCard/);
});

test("a blank trump card is its suit and nothing else", () => {
  /* It stands for the trump once the card itself has gone into a hand, so it
     must not look like any card somebody might be holding. */
  const { suitEl } = deckOf(Bura);
  for (let s = 0; s < 4; s++) assert.deepEqual(at(suitEl(s)), [9, s]);
});

function ruleFor(selector) {
  const i = css.indexOf(selector + "{");
  assert.notEqual(i, -1, `no rule for ${selector}`);
  const open = css.indexOf("{", i);
  return css.slice(open + 1, css.indexOf("}", open));
}

test("the trump box's own card is not shrunk to match the fans around it", () => {
  /* This is the one card at the table a player must be able to read. It used
     to inherit --jkW/--jkH exactly, so on a narrow window it shrank in step
     with the stock pile and the hand until it read as a smear of colour. */
  const box = ruleFor(".btable.jk .trumpBox .card");
  assert.match(box, /width\s*:\s*max\(\s*\d+px/, "no floor under the card's width");
  assert.match(box, /height\s*:\s*max\(\s*\d+px/, "no floor under the card's height");
});

test("a card is never squashed: wherever its size is written, it is 2 by 3", () => {
  const rules = css.match(/[^{}]*\.card[^{}]*\{[^}]*\}/g) || [];
  let seen = 0;
  for (const r of rules) {
    const w = /[^-]width\s*:\s*(\d+)px/.exec(r), h = /[^-]height\s*:\s*(\d+)px/.exec(r);
    if (!w || !h) continue;
    seen++;
    assert.ok(Math.abs(h[1] / w[1] - 1.5) < 0.03, r.trim().slice(0, 90));
  }
  assert.ok(seen >= 5, "found only " + seen + " sizes");
});

test("a card you cannot play stays a card", () => {
  const dim = ruleFor(".card.dim");
  assert.match(dim, /brightness\(/);
  assert.doesNotMatch(dim, /opacity/, "paper at half opacity over green cloth is green");
});
