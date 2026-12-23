/* =====================================================================
   The second language, and whether it actually covers the app.

   Georgian is the source: every string is written in Georgian where it stands,
   and i18n.js says what each one is in English. That is a good arrangement with
   one failure mode, and it is a silent one — a new string simply stays Georgian
   in front of an English-speaking player. Nothing throws, nothing logs, and it
   is invisible to anybody who reads Georgian, which is everybody who works on
   this.

   So the dictionary is checked against the app rather than against itself: every
   Georgian string a player can SEE, run through i18n's own matcher. "Covered"
   here means exactly what it means at runtime, because it is the same function.
   ===================================================================== */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUB = path.join(ROOT, "public");
const KA = /[ა-ჿ]/;

/* Load i18n the way a browser does. Every global it touches has to be handed
   in as a PARAMETER: inside the function body `localStorage` is a bare global,
   and if the read throws, i18n's own catch swallows it and the dictionary
   quietly reports itself as switched off — which made a first draft of this
   test find 585 "missing" strings, all of them false. */
function loadI18N() {
  const doc = { addEventListener() {}, documentElement: { setAttribute() {} },
                body: null, readyState: "complete", title: "" };
  const g = { navigator: { language: "en" }, document: doc };
  g.window = g;
  new Function("window", "document", "localStorage", "MutationObserver",
    readFileSync(path.join(PUB, "js", "i18n.js"), "utf8"))
    .call(g, g, doc, { getItem: () => "en", setItem() {} },
          function () { return { observe() {} }; });
  assert.equal(g.I18N.lang, "en", "the harness did not switch the dictionary on");
  return g.I18N;
}
const I18N = loadI18N();
const covered = (s) => I18N.t(s) !== s;
const norm = (s) => s.trim().replace(/[\s ]+/g, " ");

/* Cut out anything marked data-raw before looking for Georgian in it. That
   attribute is i18n's own "keep out of this subtree", and demanding
   dictionary entries for text the dictionary must never touch would be the
   test contradicting the rule it exists to protect. Two things wear it: a
   player's name, and the privacy policy — which carries both languages
   written out in full and shows one, because a policy is the one text where
   a half-translated sentence is worse than none. */
function withoutRaw(html) {
  for (;;) {
    const at = html.search(/<(\w+)[^>]*\sdata-raw[=\s>]/);
    if (at < 0) return html;
    const tag = /<(\w+)/.exec(html.slice(at))[1];
    const open = new RegExp("<" + tag + "\\b", "g");
    const close = new RegExp("</" + tag + "\\s*>", "g");
    let depth = 0, i = at, end = html.length;
    while (i < html.length) {
      open.lastIndex = close.lastIndex = i;
      const o = open.exec(html);
      const c = close.exec(html);
      if (!c) break;                       // unbalanced: take the rest of it
      if (o && o.index < c.index) { depth++; i = o.index + 1; continue; }
      depth--;
      i = c.index + 1;
      if (depth === 0) { end = c.index + c[0].length; break; }
    }
    html = html.slice(0, at) + " " + html.slice(end);
  }
}

const screens = readdirSync(PUB).filter((f) => f.endsWith(".html"));
/* Two design sketches that no player ever opens. They are kept because they
   are what the boards were drawn from, not because they are screens. */
const SKETCHES = new Set(["neon.html", "wood.html"]);

test("the dictionary is switched on, and it translates", () => {
  assert.equal(I18N.t("აირჩიე თამაში"), "Choose a game");
  assert.equal(I18N.t("ნარდი"), "Backgammon", "the English name is a transliteration");
  assert.equal(I18N.t("დამკა"), "Checkers", "the English name is a transliteration");
});

test("every word written into a screen has an English one", () => {
  /* Text nodes and the three attributes i18n walks. This is the half that is
     certain: it is on the page before a single line of script runs. */
  const missing = [];
  for (const f of screens) {
    if (SKETCHES.has(f)) continue;
    const html = withoutRaw(readFileSync(path.join(PUB, f), "utf8")
      .replace(/<script[\s\S]*?<\/script>/g, " ")
      .replace(/<style[\s\S]*?<\/style>/g, " ")
      .replace(/<!--[\s\S]*?-->/g, " "));
    for (const m of html.matchAll(/\b(placeholder|title|aria-label)="([^"]*)"/g)) {
      const s = norm(m[2]);
      if (KA.test(s) && !covered(s)) missing.push(`${f} @${m[1]}: ${s}`);
    }
    for (const piece of html.split(/<[^>]*>/)) {
      const s = norm(piece);
      /* A single letter is an INITIAL, not a word — the one in the avatar is a
         placeholder that script replaces with the first letter of whoever is
         actually signed in, in whatever language they are reading. */
      if (s.length < 2) continue;
      if (s && KA.test(s) && !covered(s)) missing.push(`${f}: ${s}`);
    }
  }
  assert.deepEqual(missing, [], "these stay Georgian on an English screen");
});

test("what a browser tab says has an English one too", () => {
  /* The title lives in the HEAD, which the walker never reaches — it is given
     the body. So this went untranslated on every screen for a long time, in the
     tab, in bookmarks and in the app switcher, and nobody could see it because
     the page underneath was already English. */
  const i18n = readFileSync(path.join(PUB, "js", "i18n.js"), "utf8");
  assert.match(i18n, /document\.title = one\(document\.title\)/,
    "the title is never translated");
  for (const f of screens) {
    if (SKETCHES.has(f)) continue;
    const t = (readFileSync(path.join(PUB, f), "utf8").match(/<title>([^<]+)<\/title>/) || [])[1];
    assert.ok(t, f + " has no title");
    if (!KA.test(t)) continue;              // already written in English
    assert.ok(covered(norm(t)), f + ": the tab stays Georgian — " + t);
  }
});

/* ---------------- the two files that are almost all words ---------------- */

test("every achievement and every thing in the shop is named in English", () => {
  /* A player reading English opened their profile to a wall of Georgian: the
     shop's colours and every achievement's name and hint. Thirty-five strings,
     all of them user-facing, none of them in the dictionary. */
  const src = readFileSync(path.join(PUB, "js", "progress.js"), "utf8");
  const missing = [];
  for (const m of src.matchAll(/\b(?:title|hint):\s*"([^"]+)"/g))
    if (KA.test(m[1]) && !covered(m[1])) missing.push(m[1]);
  assert.deepEqual(missing, [], "these stay Georgian in the profile and the shop");
});

test("every tip on the match card is written in both languages", () => {
  const src = readFileSync(path.join(PUB, "js", "versus.js"), "utf8");
  const block = src.slice(src.indexOf("const TIPS"), src.indexOf("const pick"));
  const tips = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((s) => KA.test(s));
  assert.ok(tips.length >= 10, "found only " + tips.length + " tips");
  const missing = tips.filter((s) => !covered(s));
  assert.deepEqual(missing, [], "these stay Georgian on the match card");
});

/* ---------------- the sentences a screen builds ---------------- */

test("a sentence built around a number or a name is matched whole", () => {
  /* The dictionary is looked up with the WHOLE of what landed on screen, so a
     fragment like "ველოდებით — " could never match anything on its own. These
     have to be patterns, and the patterns have to be the shape of the finished
     line. */
  const cases = [
    "კომპიუტერმა ითამაშა [3–5] — ახლა შენი სვლაა",
    "სვლა არ გაქვს. აირჩიე ქვა (7 ასაღები, ბოლო 2 რჩება).",
    "მოწინააღმდეგე ×2 ფსონს გთავაზობს. თუ არ დათანხმდი, მატჩს კარგავ.",
    "შეთავაზება გაგზავნილია — ×4. ველოდებით პასუხს.",
    "ველოდებით — ლაშა, ნიკა",
    "ხელი აიღო — ლაშა",
    "ლაშა ჩამოვიდა",
    "ლაშა გავიდა",
  ];
  const missing = cases.filter((s) => !covered(s));
  assert.deepEqual(missing, [], "these reach a player as Georgian");
});

test("a sentence is translated whole or not at all", () => {
  /* Georgian glues its endings on, so swapping the words a sentence happens to
     contain produced things like "ცოცხალ Opponentსთან". The rule is written
     into i18n and this is here so nobody undoes it in the name of coverage. */
  const i18n = readFileSync(path.join(PUB, "js", "i18n.js"), "utf8");
  assert.match(i18n, /A sentence is translated whole or not at all/,
    "the rule is no longer written down");
  assert.equal(I18N.t("ეს წინადადება ლექსიკონში არ არის"),
    "ეს წინადადება ლექსიკონში არ არის",
    "an unknown sentence came back changed, which means words are being swapped");
});

/* ---------------- what a player wrote is not ours to change ---------------- */

test("a player's own name is never looked up in the dictionary", () => {
  /* The computer's opponents are called გიორგი, დათო and ნინო, and those ARE
     in the dictionary so an English reader can say them. Names go through the
     same walker as labels, so a real player with one of those names had it
     rewritten in front of them — and somebody who called themselves ერთი was
     shown to everybody as "One".

     `data-raw` is how an element says "this subtree is somebody's text, leave
     it alone". */
  const i18n = readFileSync(path.join(PUB, "js", "i18n.js"), "utf8");
  assert.match(i18n, /node\.hasAttribute\("data-raw"\)\) return;/,
    "nothing can opt out of being translated");
  // it has to be checked BEFORE the text node is touched, or it does nothing
  const at = i18n.indexOf("function walk(node)");
  const body = i18n.slice(at, i18n.indexOf("\n  }", at));
  assert.ok(body.indexOf("data-raw") < body.indexOf("nodeType === 3"),
    "the guard is read after the text has already been swapped");

  // and it is actually used where a real name is shown
  assert.match(readFileSync(path.join(PUB, "index.html"), "utf8"),
    /who\.setAttribute\("data-raw", ""\)/, "the leaderboard translates names");
  assert.match(readFileSync(path.join(PUB, "js", "versus.js"), "utf8"),
    /name\.setAttribute\("data-raw", ""\)/, "the match card translates names");
  for (const f of ["nardi.html", "damka.html"]) {
    const html = readFileSync(path.join(PUB, f), "utf8");
    assert.match(html, /<b id="meName" data-raw>/, f + " translates my own name");
    assert.match(html, /<b id="themName" data-raw>/, f + " translates their name");
  }
});

test("everything the server says out loud can be read in English", () => {
  /* The table's running commentary is built in server.js around a name or a
     number, and what lands on the screen is the finished line. So each kind of
     line is finished here the way a match would finish it. */
  const lines = [
    "Ana გავიდა — მის ქვებს კომპიუტერი აგრძელებს", "Ana აიღო ბაზრიდან", "Ana: [2–3] — +10 ქულა!",
    "Ana — სვლის დრო გავიდა, მარაგი იხარჯება", "Ana — დრო გავიდა, კომპიუტერმა ითამაშა",
    "Ana — დრო ამოიწურა", "დაიწყო — სამკარტა", "დაიწყო — ხუთკარტა", "დაიწყო — 24 ხელი", "დაიწყო",
    "Ana მიიღო", "Ana დათმო", "Ana — ბურა!", "Ana — მალუტკა!", "Ana ჩამოვიდა 2 კარტით",
    "Ana გაჭრა", "Ana ვერ გაჭრა", "Ana — ბეზი", "ხელი დასრულდა", "Ana გახსნა [3–3]",
    "ახალი ხელი — იწყებს Ana", "Ana: პასი", "ბლოკი — ფრე (თანაბარი ქულა) | ანგარიში 10 : 20",
    "ბლოკი! Ana — +5 ქულა | ანგარიში 75 : 75 — რიბა! დამატებითი ხელი",
    "Ana დაასრულა ხელი — +15 ქულა | ანგარიში 80 : 20", "მაგიდა შედგა — აირჩიეთ წყვილები",
    "მოწინააღმდეგე მოიძებნა!", "მეგობარი შემოვიდა!", "ველოდებით — 1/4", "გაუზიარე კოდი მეგობრებს",
    "Ana + Beka — წყვილი", "Ana ელოდება თავის წყვილს", "ფსონი ×2", "Ana: დავი", "Ana: ვარ — სწორი!",
    "Ana: ვარ — არასწორი", "Ana დაბრუნდა", "Ana გავიდა — 3/4", "Ana — კავშირი გაწყდა, ველოდებით…",
    "Ana — ადგილი დაცულია, ქვებს კომპიუტერი აგრძელებს", "თანაბარია — თავიდან", "სვლა არ არის",
    "სვლა აღარ არის", "ქვები აღარ დარჩა", "ფრე", "მარსი", "კოკა", "მოგება",
    // and what a screen builds for itself
    "მაგიდა სავსეა — 12 წმ-ში ავტომატურად დავსხდებით", "(შენ)", "მარაგი იხარჯება", "მათი მარაგი",
    "+50 (ბალანსი 1,050)", "ანგარიში 75 : 50 ·", "ანგარიში 75 : 50 · 🪙 +50 (ბალანსი 1,050)",
    "Ana ფიქრობს", "მოწინააღმდეგე ფიქრობს", "· 89 წმ", "დაფა ცარიელია", "დონე 3", "+50 · სერია 1 დღე",
    "გაუზიარე ეს კოდი მეგობარს · 1/2", "2v2 (წყვილებით) · 75 ქულა · 3/4", "ნარდი — თამაში მიდის",
    "დამკა — მაგიდა ველოდება", "ხელში დარჩა — Ana: 7 → 10 (მრგვალდება ხუთამდე)",
  ];
  const bad = lines.filter((l) => /[ა-ჿ]/.test(I18N.t(l))).map((l) => l + "  →  " + I18N.t(l));
  assert.deepEqual(bad, [], "still Georgian, or half of it is:\n" + bad.join("\n"));
});

test("lines the screens put together are read whole as well", () => {
  /* Each of these was half Georgian in an English game: a wider pattern caught
     it first, or the dictionary only knew a piece of it. */
  for (const line of ["მზადაა", "უკან", "ანგარიში 0 : 3", "ანგარიში 70 : 100 (მიზანი 75)", "+1 · ანგარიში 1 : 0",
    "მარსი — +2 · ანგარიში 2 : 0", "შემდეგი პარტია", "უპასუხე (0/1)", "ჩამოდი (2)", "ჩამოდი",
    "კომპიუტერმა გაჭრა", "კომპიუტერმა ვერ გაჭრა", "ქულა 39 : 81 · 1 ქულა", "ქულა 60 : 60 — არავინ იწერს",
    "აიღე [1–4], მაინც არ ჯდება — აიღე კიდევ (9).", "კომპიუტერს დარჩა 12 ქულა → 10 (მრგვალდება ხუთამდე)"])
    assert.doesNotMatch(I18N.t(line), /[\u10A0-\u10FF]/, line + " → " + I18N.t(line));
});
