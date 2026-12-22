/* =====================================================================
   The pictures and the sounds.

   Everything a table is made of was rendered (tools/blender), packed
   (tools/pack.py) and synthesised (tools/sounds.py) somewhere else, and a file
   that is missing or was packed to another plan does not throw. It is a table
   with an invisible checker on it.
   ===================================================================== */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const read = (...p) => readFileSync(path.join(PUB, ...p), "utf8");
const GAMES = ["game", "online", "bura", "buraonline", "joker", "jokeronline", "nardi", "damka"];

// the size a webp says it is, still or animated
function sizeOf(file) {
  const b = readFileSync(path.join(PUB, "art", file + ".webp"));
  assert.equal(b.toString("latin1", 0, 4) + b.toString("latin1", 8, 12), "RIFFWEBP", file);
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  const n = b.readUInt32LE(21);
  return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1];
}

test("every picture a stylesheet or a screen names is in the app", () => {
  let seen = 0;
  const files = [...readdirSync(path.join(PUB, "css")).map((f) => ["css", f]),
    ...readdirSync(PUB).filter((f) => f.endsWith(".html")).map((f) => [f])];
  for (const f of files)
    for (const [, name] of read(...f).matchAll(/art\/([\w-]+\.webp)/g)) {
      seen++;
      assert.ok(existsSync(path.join(PUB, "art", name)), f.join("/") + " wants art/" + name);
    }
  assert.ok(seen > 12, "found only " + seen);
});

test("everything the shop sells has all its pictures", () => {
  /* A set is five or six files, and a player who paid for one that lacks the
     lying tile finds out in the middle of a hand. */
  const src = readdirSync(path.join(PUB, "js")).map((f) => read("js", f)).join("\n")
    + readFileSync(path.join(PUB, "..", "server.js"), "utf8");
  const ids = new Set([...src.matchAll(/["'](table|tiles)-([a-z]+)["']/g)].map((m) => m[1] + "-" + m[2]));
  assert.ok(ids.size >= 10, "found only " + [...ids]);
  for (const id of ids) {
    const [kind, skin] = id.split("-");
    const want = kind === "table" ? ["rim-" + skin]
      : ["h", "v", "sh", "sv"].map((o) => `tile-${skin}-${o}`).concat("pip-" + skin, "dice-" + skin);
    for (const w of want) assert.ok(existsSync(path.join(PUB, "art", w + ".webp")), id + " has no " + w);
  }
});

test("the sheets are cut the way the stylesheets cut them", () => {
  for (const f of readdirSync(path.join(PUB, "art")).filter((x) => x.startsWith("dice-"))) {
    const [w, h] = sizeOf(f.slice(0, -5));
    assert.equal(w % 18, 0, f); assert.equal(h % 6, 0, f);
    assert.equal(w / 18, h / 6, f + ": a frame is square");
  }
  const [w, h] = sizeOf("cards");
  assert.equal(w % 11, 0); assert.equal(h % 4, 0);
  assert.ok(Math.abs((h / 4) / (w / 11) - 1.5) < 0.01, "a card is 2 by 3");
});

test("the boards are the shape their frames are", () => {
  // case + overhang, as board.css stretches it: 19.126 x 11.32 and 102.21%
  const near = ([w, h], want, n) => assert.ok(Math.abs(w / h - want) < 0.01, `${n} is ${w}x${h}`);
  near(sizeOf("nardi"), 19.126 / (11.32 * 1.0221), "nardi");
  near(sizeOf("damka"), 9.24 / (9.24 * 1.01515), "damka");
  near(sizeOf("open"), (19.126 * 1.12) / (11.32 * 1.42), "the film of the case");
});

test("the pictures stay small enough to be downloaded on a phone", () => {
  const all = readdirSync(path.join(PUB, "art")).reduce((n, f) => n + statSync(path.join(PUB, "art", f)).size, 0);
  assert.ok(all < 6e6, (all / 1e6).toFixed(1) + " MB of pictures");
});

test("every sound has its recordings, and every sound that is played exists", () => {
  const src = read("js", "sound.js");
  const files = new Set(readdirSync(path.join(PUB, "snd")));
  const bank = [...src.slice(src.indexOf("const BANK = {")).split("};")[0]
    .matchAll(/\["(\w+)", (\d+), [\d.]+\]/g)];
  assert.ok(bank.length > 18, "found only " + bank.length + " sounds");
  for (const [, n, many] of bank)
    for (let k = 0; k < +many; k++) {
      const stem = +many > 1 ? n + k : n;
      assert.ok(files.has(stem + ".wav") || files.has(stem + ".mp3"), "no recording of " + stem);
    }
  for (const g of GAMES)
    for (const [, n] of read(g + ".html").matchAll(/Sound\.play\(\s*"(\w+)"/g))
      assert.match(src, new RegExp("\\b" + n + "\\s*:"), g + ".html plays " + n + ", which nobody recorded");
});

test("every table says what it is made of, and its pieces travel", () => {
  for (const g of GAMES) {
    const src = read(g + ".html");
    assert.match(src, /Sound\.use\("(bone|wood|card)"\)/, g + " never loads its own sounds");
    assert.match(src, /js\/motion\.js/, g + " does not load the hand that moves the pieces");
    assert.match(src, /Motion\.sync|Cards\.carry|Tiles\.carry/, g + " never tells it anything");
  }
});
