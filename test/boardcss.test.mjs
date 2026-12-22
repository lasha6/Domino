/* =====================================================================
   The board screens, checked by reading what they are made of.

   Everything in here is something that went wrong on screen and could not fail
   a test that only runs the rules: a highlight with no height, a cube flattened
   into a line, a mark that faded out at the one end half the board shows you.
   Reading the stylesheet is blunt, but it catches exactly the mistakes that
   were actually made, and it costs nothing to run.
   ===================================================================== */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../public/css/board.css", import.meta.url), "utf8");
const screens = ["nardi", "damka"].map((n) => ({
  name: n,
  html: readFileSync(new URL(`../public/${n}.html`, import.meta.url), "utf8"),
}));

function ruleFor(selector) {
  const i = css.indexOf(selector + "{");
  const j = css.indexOf(selector + " {");
  const at = i >= 0 ? i : j;
  assert.notEqual(at, -1, `no rule for ${selector}`);
  const open = css.indexOf("{", at);
  return css.slice(open + 1, css.indexOf("}", open));
}

/* ---------------- layout ---------------- */

test("a point keeps its height even with nothing on it", () => {
  /* The bottom row aligned its points to flex-end, which sized each one to its
     checkers. An empty point has none, so it had no height, so nothing could be
     drawn on it — every "you may go here" mark in the near half of the board
     was invisible, and the player asked why his side was blank. */
  assert.match(ruleFor(".nrow"), /align-items\s*:\s*stretch/,
    ".nrow must stretch its points to the full row");
  const bottom = css.match(/\.nrow\.nbot\{([^}]*)\}/);
  if (bottom) assert.doesNotMatch(bottom[1], /align-items/,
    ".nrow.nbot must not size its points to their contents");
});

test("the stacks still sit against the outer edge", () => {
  assert.match(ruleFor(".nrow.nbot .npt"), /flex-direction\s*:\s*column-reverse/);
});

/* ---------------- the dice ---------------- */

test("a spent die goes into shadow and is never seen through", () => {
  /* Ivory at a third of its opacity over walnut is brown, and stops being a
     die. The same rule the dominoes and the cards keep. */
  const spent = ruleFor(".d3.spent .cube");
  assert.match(spent, /brightness\(/);
  assert.doesNotMatch(spent, /opacity/);
});

test("a die rests on the face the engine rolled", () => {
  /* The sheet has a row for every face and the last of its eighteen columns is
     the die at rest. The resting picture is written in the stylesheet, so a
     throw that never plays — a phone that was locked — still ends on it. */
  const cube = ruleFor(".d3 .cube");
  assert.match(cube, /var\(--diceImg\) 100% calc\(\(var\(--v\) - 1\) \* 20%\) \/ 1800% 600%/);
  const nardi = screens[0].html;
  assert.match(nardi, /const ROLL = 18;/, "the throw steps through as many frames as the sheet has");
  assert.match(nardi, /const row = \(v - 1\) \* 20 \+ "%"/, "and stays on the row of its own face");
});

test("the dice layer takes no taps", () => {
  // they land among the checkers; touching one must reach the board beneath
  assert.match(ruleFor(".diceLayer"), /pointer-events\s*:\s*none/);
});

/* ---------------- the marks a player plays by ---------------- */

test("the three marks are told apart, and none of them is the same as another", () => {
  const can = ruleFor(".npt.can .tri") + ruleFor(".npt.can .tri::after");
  const from = ruleFor(".npt.from .tri") + ruleFor(".npt.from .tri::after");
  const pick = ruleFor(".npt.pick .tri");
  assert.notEqual(can, from);
  assert.notEqual(can, pick);
  assert.notEqual(from, pick);
  assert.ok(css.includes(".npt.pick .chk:last-child"),
    "the top checker of a stack is marked too, where the finger goes");
  assert.ok(css.includes(".npt.from .chk:last-child"),
    "and the one in hand more strongly");
});

test("a mark reads the same either way up", () => {
  /* The bottom row is the top row upside down. A mark painted as a
     top-to-bottom gradient fades out at exactly the end that half of the board
     shows you, which is how the near half came to look unmarked. */
  for (const sel of [".npt.can .tri", ".npt.from .tri", ".npt.pick .tri"])
    assert.doesNotMatch(ruleFor(sel), /linear-gradient/,
      sel + " must not depend on which way the point points");
});

/* ---------------- opening the case ---------------- */

test("the case opens, and there is a board whether the film of it plays or not", () => {
  /* Hinged down the MIDDLE and opened like a book — tools/blender/boards.py
     turns the leaf about the vertical axis. What this screen must never do is
     depend on it: the case is hidden while the film plays, so whatever happens
     to the film, a timer has to bring the case back. */
  const py = readFileSync(new URL("../tools/blender/boards.py", import.meta.url), "utf8");
  assert.match(py, /hinge\.rotation_euler = \(0, math\.radians\(a\), 0\)/, "about the vertical seam");
  const nardi = screens[0].html;
  const open = nardi.slice(nardi.indexOf("function openCase("), nardi.indexOf("async function intro("));
  const timer = open.indexOf("setTimeout(shut");
  assert.ok(timer > 0 && timer < open.indexOf("film.then("),
    "the timer that takes the film away is set before the film is asked for");
  assert.match(open, /classList\.remove\("opening"\)/);
});


/* ---------------- the look ---------------- */



test("every picture travels with the app", () => {
  /* The APK has to work with no network at all: a drawing is either written
     into the stylesheet or a file beside it. test/art.test.mjs checks that the
     files are there. */
  const urls = css.match(/url\(([^)]*)\)/g) || [];
  assert.ok(urls.length >= 6, `found ${urls.length} pictures`);
  for (const u of urls)
    assert.match(u, /^url\((?:'data:image\/svg\+xml|\.\.\/art\/[\w-]+\.webp\))/,
      "a board must not fetch anything: " + u.slice(0, 60));
});

test("the ornament is drawn, never typed", () => {
  /* No emoji anywhere on these two screens — not in the markup, not in the
     script that fills it in. An emoji is somebody else's drawing, at somebody
     else's size, in whatever style the phone happens to ship. */
  // arrows are typography, not emoji: the back button and the score keep theirs
  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
  for (const s of screens) {
    const found = s.html.split("\n")
      .map((line, i) => ({ line: line.trim(), i: i + 1 }))
      .filter((x) => emoji.test(x.line));
    assert.deepEqual(found.map((f) => `${s.name}.html:${f.i} ${f.line.slice(0, 60)}`), [],
      "these lines carry an emoji");
  }
});

test("the palette is the one that was asked for", () => {
  /* Walnut, wine, ivory, brass, navy — and no green baize, which is the card
     tables' and was what these screens inherited. */
  const root = css.slice(css.indexOf(":root{"), css.indexOf("}", css.indexOf(":root{")));
  for (const token of ["--wal", "--wine", "--ivory", "--br", "--nv-bg"])
    assert.ok(root.includes(token + ":"), "the palette names " + token);
  /* The board itself is wood and never felt. The page BEHIND it is whatever
     table the player bought, which is the one place --baize belongs. */
  for (const sel of [".boardFrame", ".nboard", ".npt .tri", ".chk", ".ntray", ".nmid"])
    assert.doesNotMatch(ruleFor(sel), /var\(--baize/,
      sel + " is wood, not green felt");
});

test("a checker's colour is not for sale", () => {
  /* It is how a player tells his own fifteen from the other fifteen. The dice
     follow the shop; the checkers never do. */
  for (const sel of [".chk.w, .pc.w", ".chk.b, .pc.b"])
    assert.match(ruleFor(sel), /--piece:url\(\.\.\/art\/chk-[wb]\.webp\)/);
  assert.doesNotMatch(ruleFor(".chk::before, .pc::before"), /--bone|--pip/);
});

test("the screen and the model agree about how the case is built", () => {
  /* The board is a picture and fit() lays the points over it. The proportions
     are written down twice, in two languages, and when they last disagreed
     every stack at the edge stood half off its point. */
  const py = readFileSync(new URL("../tools/blender/boards.py", import.meta.url), "utf8");
  const num = (re, src) => +(re.exec(src) || [])[1];
  const inner = num(/^INNER = ([\d.]+)/m, py);
  const [, tray, bar, dv] = /^TRAY, BAR, DV = ([\d.]+), ([\d.]+), ([\d.]+)/m.exec(py).map(Number);
  const [, side, pad] = /^SIDE, PAD = ([\d.]+), ([\d.]+)/m.exec(py).map(Number);
  const fw = inner + bar + 2 * (tray + dv);
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.001 * Math.max(1, b), `${what}: ${a} on screen, ${b} in the model`);
  const nardi = screens[0].html;
  near(num(/boardW = boardH \* ([\d.]+)/, nardi), fw / 10, "the field");
  near(num(/side = boardH \* ([\d.]+)/, nardi), side / 10, "the ends");
  near(num(/pad = boardH \* ([\d.]+)/, nardi), pad / 10, "the rails");
  near(num(/trayF = ([\d.]+)/, nardi), tray / fw, "a tray");
  near(num(/barF = ([\d.]+)/, nardi), bar / fw, "the bar");
  near(num(/dvF = ([\d.]+)/, nardi), dv / fw, "a wall");
});

test("the carving does not depend on a unit a WebView may not have", () => {
  /* An unsupported unit does not degrade — it invalidates the whole
     declaration, and the text falls back to whatever it inherited. */
  assert.doesNotMatch(css, /cqw|cqi|cqh/, "no container units in here");
});

test("a checker sits inside its point, never across it", () => {
  /* The checker was 92% of its column and the point only 74% of it, so every
     piece straddled the inlay it was supposed to be standing on and the board
     read as a toy. The two numbers live in different files — the width of the
     point is CSS, the size of the checker is arithmetic in fit() — which is
     exactly why nothing noticed. */
  const nardi = readFileSync(new URL("../public/nardi.html", import.meta.url), "utf8");
  const chk = /inner\s*\/\s*12\s*\*\s*([\d.]+)/.exec(nardi);
  assert.ok(chk, "fit() sizes the checker from the width of a column");
  const tri = ruleFor(".npt .tri");
  const side = /left\s*:\s*([\d.]+)%/.exec(tri);
  assert.ok(side, "the point is inset from the sides of its column");
  const ptW = 1 - 2 * (+side[1] / 100);
  assert.ok(+chk[1] < ptW - 0.05,
    `a checker of ${+chk[1]} of the column cannot stand on a point of ${ptW.toFixed(2)}`);
});

test("five checkers fill a point, which is what a real board looks like", () => {
  const nardi = readFileSync(new URL("../public/nardi.html", import.meta.url), "utf8");
  const tall = /boardH\s*\/\s*2\s*\/\s*([\d.]+)/.exec(nardi);
  assert.ok(tall, "fit() also sizes the checker from the height of a row");
  const tri = ruleFor(".npt .tri");
  const top = +/top\s*:\s*([\d.]+)%/.exec(tri)[1] / 100;
  const bot = +/bottom\s*:\s*([\d.]+)%/.exec(tri)[1] / 100;
  const pointLen = 1 - top - bot;          // as a fraction of half the board
  const five = 5 / +tall[1];
  assert.ok(Math.abs(five - pointLen) < 0.06,
    `five checkers come to ${five.toFixed(3)} of a row and the point is ${pointLen.toFixed(3)}`);
  assert.ok(bot > 0.06, "and the tips stop short of each other, leaving the field open");
});

test("the tray is a compartment, behind a wall", () => {
  /* Borne-off checkers lay on a strip of wood with nothing between them and
     the field, so they read as pieces dropped at the edge rather than put
     away. A real case has a raised divider there. The wall has to exist in the
     markup as well as the stylesheet, and it has to come between the field and
     the tray — an order flex will honour and nothing else here would notice. */
  const nardi = readFileSync(new URL("../public/nardi.html", import.meta.url), "utf8");
  const order = /wrap\.appendChild\(cols\);\s*wrap\.appendChild\((\w+)\);\s*wrap\.appendChild\(tray\)/
    .exec(nardi);
  assert.ok(order, "the field, then the wall, then the tray");
  assert.ok(nardi.includes(order[1] + '.className = "ndiv"'),
    "and the thing between them is the wall");
  assert.match(nardi, /--dvW/, "which fit() gives a width in pixels");

  const at = css.indexOf("\n.ndiv{");
  assert.notEqual(at, -1, "the wall has a rule of its own");
  const dv = css.slice(at, css.indexOf("}", at));
  assert.match(dv, /width\s*:\s*var\(--dvW/);

  /* And the cross-piece inside the tray: one player's borne-off checkers above
     it, the other's below. Without it a full tray is one heap and you cannot
     see at a glance who has taken off how many. */
  const trayHalves = /id="offTop"[^]*?id="offBot"/.exec(nardi);
  assert.ok(trayHalves && trayHalves[0].includes('class="tdiv"'),
    "the cross-piece sits between the two halves of the tray");
  const td = css.indexOf("\n.tdiv{");
  assert.notEqual(td, -1, "and it has a rule of its own");
  const cross = css.slice(td, css.indexOf("}", td));
  assert.match(cross, /height\s*:\s*var\(--dvW/, "as thick as the wall beside it");
});

test("the controls stand on the board, not in a column beside it", () => {
  /* A column down the side cost the board width, and on a phone the board has
     none to give. They sit in the band between the point tips instead, where
     no checker ever stands — which only works if fit() measures that band and
     tells the stylesheet where it is. */
  const nardi = readFileSync(new URL("../public/nardi.html", import.meta.url), "utf8");
  const panel = (/[\r\n]\.sidePanel\{([^}]*)\}/.exec(css) || [])[1];
  assert.ok(panel, "the controls have a rule of their own");
  assert.match(panel, /position\s*:\s*absolute/, "laid on the board, not laid out beside it");
  assert.match(panel, /var\(--ctlX/, "at a place the screen worked out");
  assert.match(panel, /var\(--ctlY/);
  for (const v of ["--ctlX", "--ctlY", "--ctlH"])
    assert.ok(nardi.includes('setProperty("' + v + '"'),
      "fit() measures " + v + " from the board it just sized");
  assert.doesNotMatch(nardi, /--sideW/, "the old side column is gone, not just hidden");
});

test("a button that cannot be pressed gets out of the way", () => {
  /* On the felt there is no room for a dead button: ×2 goes the moment the
     dice are thrown and უკან only arrives with the first move. მზადაა is the
     exception — it stays and dims, because it is the one thing the player is
     waiting to be allowed to do. */
  const nardi = readFileSync(new URL("../public/nardi.html", import.meta.url), "utf8");
  assert.match(nardi, /alt\.style\.display\s*=\s*alt\.disabled\s*\?\s*"none"/,
    "the second button is there only when it can be used");
});

test("the button on the felt keeps a readable word in it", () => {
  /* The band between the tips is all the height there is, and on a small phone
     a share of it came to eight pixels. */
  const btn = ruleFor(".sideBtn");
  assert.match(btn, /font-size\s*:\s*max\(\s*1\d px|font-size\s*:\s*max\(\s*1\dpx/,
    "the type size has a floor under it");
});

test("the table a player bought follows them to the board", () => {
  /* The shop writes --baize-* on the root. The board screens used a navy of
     their own and ignored it, so a green or a blue table stopped at the door. */
  const body = ruleFor("body");
  assert.match(body, /var\(--baize-deep/, "the felt behind the board is the one that was bought");
  assert.match(body, /var\(--baize-deep,\s*var\(--nv-bg\)\)/,
    "and the navy is still what it falls back to");
});
