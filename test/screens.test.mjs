/* =====================================================================
   Every screen's own script has to PARSE.

   This exists because of a real one that shipped. An edit was anchored on a
   line like

       if (st.hand) { ... }
       else paintWaiting(st);

   and a call was inserted between the two — which is a syntax error, so the
   browser threw away the WHOLE inline script. The socket was never created
   and the screen sat forever on "სერვერს ვუკავშირდები", looking exactly like
   a server that was down. Nothing else in the suite could see it: the server
   was fine, and every test here talks to the server.

   A parse is not a run — this cannot tell whether a screen behaves — but a
   file that does not parse cannot behave at all, and that is worth one cheap
   check over every screen in the app.
   ===================================================================== */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PUB = fileURLToPath(new URL("../public", import.meta.url));
const screens = readdirSync(PUB).filter((f) => f.endsWith(".html"));

/* Inline blocks only: a <script src> is a file of its own and is checked
   below. `type="module"` is parsed as a module, the rest as a script. */
function blocks(html) {
  const out = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || "";
    if (/\bsrc=/.test(attrs)) continue;
    out.push({ code: m[2], module: /type\s*=\s*["']module["']/.test(attrs) });
  }
  return out;
}

test("every screen has at least one script, and all of them parse", () => {
  assert.ok(screens.length >= 8, "found " + screens.length + " screens");
  const broken = [];
  for (const f of screens) {
    const html = readFileSync(path.join(PUB, f), "utf8");
    const bs = blocks(html);
    bs.forEach((b, i) => {
      try {
        // a Function body is parsed as a script, which is what these are
        if (!b.module) new Function(b.code);
      } catch (e) {
        broken.push(`${f} block ${i + 1}: ${e.message}`);
      }
    });
  }
  assert.deepEqual(broken, [], "these screens would throw their script away");
});

test("every script file the screens load parses too", () => {
  const dir = path.join(PUB, "js");
  const broken = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    if (f === "socket.io.min.js") continue;       // somebody else's, and minified
    const code = readFileSync(path.join(dir, f), "utf8");
    try { new Function(code); } catch (e) { broken.push(`${f}: ${e.message}`); }
  }
  assert.deepEqual(broken, [], "these files would not load");
});

test("no screen loads a script that is not there", () => {
  /* A missing src is silent in the same way: the page keeps going and the
     thing that file was for simply never happens. */
  const missing = [];
  for (const f of screens) {
    const html = readFileSync(path.join(PUB, f), "utf8");
    for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
      const src = m[1];
      if (/^https?:|^\/\//.test(src)) continue;   // nothing external is expected
      try { readFileSync(path.join(PUB, src)); }
      catch { missing.push(`${f} → ${src}`); }
    }
  }
  assert.deepEqual(missing, [], "these files are asked for and are not there");
});

/* =====================================================================
   A parse is not a run — and this is the gap it leaves.

   A helper declared inside one block and called from another parses
   perfectly and then throws ReferenceError the first time a state arrives.
   That is the same failure as the syntax error above (a screen that never
   gets going) with none of the same warning, so the helpers every online
   screen shares get their nesting checked: the block a helper is declared in
   must be the block, or an ancestor of the block, that uses it.

   Depth alone is not enough and that was worth finding out — two sibling
   blocks are at the same depth and see nothing of each other, which is
   exactly the mistake this is here to stop.
   ===================================================================== */

/* Brace depth at every character, with strings and comments stepped over —
   a `{` inside a selector string would otherwise make the rest of the file
   look nested. */
function depths(src) {
  const out = new Int16Array(src.length);
  let d = 0, i = 0;
  const fill = (from, to, at) => { for (let k = from; k < to && k < src.length; k++) out[k] = at; };
  while (i < src.length) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      const e = src.indexOf("\n", i); const to = e < 0 ? src.length : e;
      fill(i, to, d); i = to; continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const e = src.indexOf("*/", i); const to = e < 0 ? src.length : e + 2;
      fill(i, to, d); i = to; continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const q = c; let k = i + 1;
      while (k < src.length && src[k] !== q) { if (src[k] === "\\") k++; k++; }
      fill(i, k + 1, d); i = k + 1; continue;
    }
    if (c === "{") d++;
    out[i] = d;
    if (c === "}") d--;
    i++;
  }
  return out;
}

/* The stretch of the file the block around `at` covers. */
function scopeOf(dep, at) {
  const d = dep[at];
  let start = at, end = at;
  while (start > 0 && dep[start - 1] >= d) start--;
  while (end < dep.length - 1 && dep[end + 1] >= d) end++;
  return [start, end];
}

/* The helpers every online screen shares, plus the two that hold state the
   closing card reads. `lastState` is on the list because it was USED and never
   declared on one screen — the card threw a ReferenceError the moment a match
   ended there, and nothing in the suite could see it. */
const NAMES = ["wireEmotes", "emoteAnchor", "hints"];
// only the board screens keep a last-move tracker: the card tables have no
// board array to diff, and mark the card that landed instead
const BOARD_NAMES = ["theirs"];
const STATE = { "nardi.html": "lastState", "damka.html": "lastState",
                "online.html": "lastSt", "buraonline.html": "lastSt",
                "jokeronline.html": "lastSt" };

test("nothing a screen reads is a name it never declared", () => {
  /* A `const` that is missing does not fail until the line runs, and the line
     that reads it is the one that runs when a match ENDS — the least tested
     moment there is, and the worst one to throw in. */
  for (const [f, name] of Object.entries(STATE)) {
    const html = readFileSync(path.join(PUB, f), "utf8");
    const used = html.includes(name + ",") || html.includes(name + ")")
              || html.includes(name + " ");
    if (!used) continue;
    /* Plain string scanning again, for the same reason as below: a backslash
       that has to survive a string literal on its way into RegExp is what
       turns a word boundary into a backspace character. */
    const word = new RegExp("\\b" + name + "\\b");
    const declared = ["let ", "const ", "var "].some((kw) => {
      let i = 0;
      for (;;) {
        i = html.indexOf(kw, i);
        if (i < 0) return false;
        const stmt = html.slice(i, html.indexOf("\n", i)).split(";")[0];
        i += kw.length;
        /* Only the NAMES being declared, which is the text before each `=`.
           Taking the whole statement matched `const full = f(lastState)` and
           called that a declaration of lastState — a false positive that made
           the test pass over the exact bug it was written for. */
        if (stmt.split(",").some((part) => word.test(part.split("=")[0]))) return true;
      }
    });
    assert.ok(declared, f + " reads " + name + " and never declares it");
  }
});

test("a shared helper is never declared where the code using it cannot see it", () => {
  const ONLINE = ["online.html", "buraonline.html", "jokeronline.html",
                  "nardi.html", "damka.html"];
  for (const f of ONLINE) {
    const html = readFileSync(path.join(PUB, f), "utf8");
    const dep = depths(html);
    const names = NAMES.concat(
      f === "nardi.html" || f === "damka.html" ? BOARD_NAMES : []);
    for (const name of names) {
      /* Plain string scanning, not a built regex: a backslash that has to
         survive a string literal on its way into RegExp is exactly what
         quietly turns a word boundary into a backspace character, and a test
         that matches nothing passes. */
      let decl = html.indexOf("function " + name);
      if (decl < 0) decl = html.indexOf("const " + name);
      assert.notEqual(decl, -1, f + " never declares " + name);
      const [from, to] = scopeOf(dep, decl);

      /* Every mention, not only the ones with a `(` after them — a helper
         handed over as a value (`anchor: emoteAnchor`) is used from wherever
         it is named, and that is the mention that must be able to see it. */
      let seen = 0, i = 0;
      for (;;) {
        i = html.indexOf(name, i);
        if (i < 0) break;
        const start = i;
        i += name.length;
        if (start === decl || start === decl + 9 || start === decl + 6) continue;
        const before = html.slice(Math.max(0, start - 10), start);
        if (before.endsWith("function ") || /[\w$]$/.test(before)) continue;
        seen++;
        assert.ok(start >= from && start <= to,
          f + ": " + name + " is declared in a block the mention at " + start +
          " cannot see");
      }
      assert.ok(seen > 0, f + " declares " + name + " and never uses it");
    }
  }
});

/* =====================================================================
   iPhone.

   Every browser on iOS is Safari underneath — Chrome and Firefox there are the
   same engine wearing a different badge — so when Safari will not do a thing,
   none of them will. The Fullscreen API is one of those things: on iPhone it
   is either absent or behind a setting the player would have had to find for
   themselves. There is nothing to ask for.

   What works is "Add to Home Screen", and that needs two things from us: the
   meta tags that make the launch a real app window, and somebody telling the
   player it exists.
   ===================================================================== */

test("every screen can be launched from an iPhone home screen", () => {
  /* Without this meta the icon opens a Safari tab with all its bars, which is
     the very thing the player was trying to get rid of. It was on three
     screens out of eleven. */
  for (const f of screens) {
    const html = readFileSync(path.join(PUB, f), "utf8");
    assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes"/,
      f + " opens with Safari's bars when launched from the home screen");
    assert.match(html, /viewport-fit=cover/,
      f + " leaves the notch and the home bar cutting into the table");
  }
});

test("iPhone is told the one thing that works, once, and on the front page only", () => {
  const fs = readFileSync(path.join(PUB, "js", "fullscreen.js"), "utf8");
  assert.match(fs, /iPad\|iPhone\|iPod/, "iOS is never recognised");
  assert.match(fs, /nav\.platform === "MacIntel" && nav\.maxTouchPoints > 1/,
    "an iPad claiming to be a Mac is not recognised");
  assert.match(fs, /function tellIPhone\(\)/, "nothing is ever said");
  const tip = fs.slice(fs.indexOf("function tellIPhone()"));
  assert.match(tip, /localStorage\.getItem\(KEY\)/, "it would be said every single time");
  assert.ok(tip.includes("index"), "it would interrupt a hand");
});

test("nothing on the iPhone note can be mistaken for the action", () => {
  /* This is the whole of it, and the first version got it wrong in the most
     ordinary way: one line of text and one button reading "Got it". A player
     who wants fullscreen presses the only button on the note and expects
     fullscreen. It closed the note and did nothing else — which is all it
     COULD do, because iOS gives a page no way to add itself to a home screen.
     Only Safari's own Share menu can, and the player has to open that. */
  const fs = readFileSync(path.join(PUB, "js", "fullscreen.js"), "utf8");
  const tip = fs.slice(fs.indexOf("function tellIPhone()"));
  const labels = [...tip.matchAll(/\.textContent = "([^"]+)"/g)].map((m) => m[1]);
  const onButtons = labels.filter((t) => t === "✕");
  assert.ok(onButtons.length === 1, "the dismiss control is not a bare ✕");
  // a word on the button is what made it read as "do it"
  assert.doesNotMatch(tip, /x\.textContent = "გავიგე"/,
    "the note still has a worded button");

  // and it says, in words, where the thing actually happens
  assert.match(tip, /ბრაუზერის მენიუში/,
    "it never says the menu is the browser's, not ours");
});

test("a browser that is not Safari is sent to its own share button", () => {
  /* Chrome and Firefox on iOS are the same engine and NOT the same chrome:
     their share lives behind ⋯ rather than in a toolbar at the bottom. Sending
     somebody to the wrong corner of their own phone is worse than silence. */
  const fs = readFileSync(path.join(PUB, "js", "fullscreen.js"), "utf8");
  assert.match(fs, /CriOS\|FxiOS\|EdgiOS\|OPiOS/, "every iOS browser is told to look down");
  assert.ok(fs.includes("inSafari"), "the two are never told apart");
  assert.ok(fs.includes("Safari-ს ზოლში") && fs.includes("მისამართის გვერდით"),
    "both browsers are given the same directions");
});

test("a phone already launched from the home screen is left alone", () => {
  /* There are no bars to be rid of, so there is nothing to say and nothing to
     ask for. `navigator.standalone` is iOS's answer and the media query is
     everyone else's — neither covers the other. */
  const fs = readFileSync(path.join(PUB, "js", "fullscreen.js"), "utf8");
  assert.match(fs, /window\.navigator\.standalone/, "iOS standalone is not noticed");
  assert.match(fs, /display-mode: standalone/, "nobody else's standalone is noticed");
  const guard = fs.indexOf("if (standalone) return;");
  /* Checked for BEFORE it is compared: a missing line indexOf's to -1, which
     is less than everything, so the comparison on its own passed happily with
     the guard deleted. */
  assert.notEqual(guard, -1, "there is no guard at all");
  assert.ok(guard < fs.indexOf("function ask("),
    "it would still be asking for fullscreen inside a home-screen launch");
});

test("when a game is over nothing starts until the player says so", () => {
  /* Reported from a real game: the result was still being read when the next
     game set itself out. Against the computer every result waits for a button,
     and beside it there is always a way out. */
  const read = (f) => readFileSync(new URL("../public/" + f, import.meta.url), "utf8");
  const nardi = read("nardi.html");
  const fin = nardi.slice(nardi.indexOf("function finish()"), nardi.indexOf("let resGo"));
  assert.ok(fin.includes("Nardi.nextRound(g)"));
  assert.doesNotMatch(fin.slice(0, fin.indexOf("resGo =")), /setTimeout/, "a timer turns the round over");
  assert.match(fin, /შემდეგი პარტია/);
  for (const f of ["game.html", "bura.html", "joker.html", "nardi.html", "damka.html"]) {
    const page = read(f), i = page.indexOf('id="resultOverlay"');
    const box = page.slice(i, i + 600);
    assert.match(box, /index\.html'">გასვლა/, f + " has no way out of the result");
    assert.doesNotMatch(page, /setTimeout\((startMatch|startGame|startRound)\b/, f + " starts a game by itself");
  }
});

/* A match that ends in a line of text ends in nothing. Every screen says HOW it
   ended, and the pictures and the sound that go with it have to be there. */
test("every game shows how it ended, with a picture and not only a word", () => {
  const read = (f) => readFileSync(path.join(PUB, f), "utf8");
  const fx = read("js/fx.js");
  for (const f of ["game.html", "online.html", "bura.html", "buraonline.html", "joker.html",
                   "jokeronline.html", "nardi.html", "damka.html"]) {
    const page = read(f);
    assert.ok(/Fx\.result\(document\.querySelector\("#resultOverlay \.modal"\)/.test(page), f + " never dresses its result");
    assert.ok(page.includes("js/fx.js"), f + " does not load fx.js");
  }
  /* What breaks is the thing the game is played with. A domino falling apart
     over a draughts board made the player laugh, and not in the right place. */
  const pics = ["res-win", "res-hand", "res-draw-domino", "res-draw-damka", "res-draw-bura"];
  for (const g of ["domino", "nardi", "damka", "bura", "joker"]) {
    for (const h of ["w", "t", "b"]) pics.push(`res-lose-${g}-${h}`);
    if (g !== "domino") assert.ok(fx.includes(`"${g}"`), g + " would break a domino");
  }
  for (const n of pics) assert.ok(existsSync(path.join(PUB, "art", n + ".webp")), n);
  // the page breaks the tile and the sound cracks at one and the same moment
  const ms = Number(/BREAKS = (\d+)/.exec(fx)[1]);
  assert.ok(read("css/ui.css").includes("rsHalfT .75s cubic-bezier(.2,.9,.3,1) ." + ms / 10 + "s"), "the break and its sound have parted");
});
