/* =====================================================================
   Ways the server could be broken, or cheated, from outside.

   Every one of these was found by somebody trying, and every one worked.
   ===================================================================== */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { io } from "socket.io-client";

const require = createRequire(import.meta.url);
const Ozi = require("../public/js/ozi.js");
const Bura = require("../public/js/bura.js");
const Joker = require("../public/js/joker.js");
const Damka = require("../public/js/damka.js");

const CWD = fileURLToPath(new URL("..", import.meta.url));
const PORT = 3997, ADDR = `http://127.0.0.1:${PORT}`;
let dir, srv; const clients = [];
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "pips-holes-"));
  srv = spawn(process.execPath, ["server.js"], { cwd: CWD, env: { ...process.env, PORT: String(PORT),
    DATA_DIR: dir, DATABASE_URL: "", GOOGLE_CLIENT_ID: "", RECONNECT_GRACE: "900", PAIR_GRACE: "200" } });
  srv.log = ""; srv.exited = null;
  srv.stdout.on("data", (d) => { srv.log += d; }); srv.stderr.on("data", (d) => { srv.log += d; });
  srv.on("exit", (c) => { srv.exited = c; });
  for (let i = 0; i < 80 && !srv.log.includes("running"); i++) await wait(150);
});
after(async () => {
  clients.forEach((c) => c.close()); if (srv) srv.kill();
  await wait(200); await rm(dir, { recursive: true, force: true });
});
let n = 0;
function client() {
  const c = io(ADDR, { transports: ["websocket"], forceNew: true });
  c.last = null; c.over = null; c.failed = 0; c.table = undefined;
  c.on("state", (s) => { c.last = s; }); c.on("matchOver", (o) => { c.over = o; });
  c.on("resumeFailed", () => { c.failed++; }); c.on("atTable", (t) => { c.table = t; });
  clients.push(c); return c;
}
const until = async (fn, ms = 9000) => {
  const t0 = Date.now(); while (!fn() && Date.now() - t0 < ms) await wait(40); return !!fn();
};
const join = (c, over) => {
  c.token = c.token || "tok" + (n++);
  c.guest = { kind: "guest", id: "dev-" + c.token };
  c.emit("quickJoin", { name: "მ" + c.token, token: c.token, auth: c.guest, ...over });
};
async function table(over, size = 2) {
  const cs = []; for (let i = 0; i < size; i++) { const c = client(); cs.push(c); join(c, over); await wait(60); }
  assert.ok(await until(() => cs.every((c) => c.last && c.last.phase !== "wait")), "the table never started");
  return cs;
}
const comeBack = (old) => { const c = client(); c.token = old.token; c.emit("resume", { token: old.token }); return c; };

test("a boneyard slot is a number, not the name of something every array has", () => {
  const g = Ozi.newGame(75, 2);
  for (const bad of ["map", "length", "0", 1.5, -1, null, {}]) assert.equal(Ozi.drawSlot(g, 0, bad), null, String(bad));
  assert.ok(Array.isArray(g.boneyard) && g.hands[0].every(Array.isArray));
});

test("nonsense in every message leaves the server standing", async () => {
  const [a] = await table({ game: "domino", target: 75 });
  const junk = [undefined, null, "map", 7, [], { slot: "map" }, { cards: [{ 0: 1, 1: 5, length: 2 }] },
                { tile: "xx", side: {} }, { from: "a", die: {} }, { token: { a: 1 } }, { trump: 1.5 }];
  for (const e of ["play", "draw", "nOpen", "nRoll", "nMove", "nUndo", "nDone", "nDouble", "nDoubleAnswer", "dMove",
    "bLead", "bAnswer", "bCall", "bAccept", "bConcede", "bBura", "bVar", "jChoose", "jBid", "jPlay", "emote",
    "choosePartner", "stayAlone", "whereAmI", "resume", "peekTable", "giveUpSeat"])
    for (const j of junk) a.emit(e, j);
  await wait(500);
  assert.equal(srv.exited, null, "the process went down: " + srv.log.slice(-300));
});

test("the board never says what a player signs in with", async () => {
  const c = client(); let raw = null; c.on("board", (b) => { raw = JSON.stringify(b); });
  const [a, b] = await table({ game: "damka" });
  b.emit("leaveRoom"); await until(() => a.over);
  c.emit("board", { auth: a.guest, name: "ა" });
  assert.ok(await until(() => raw));
  assert.ok(JSON.parse(raw).top.length >= 1, "whoever beat a player who walked out is on it");
  assert.doesNotMatch(raw, /"id"|dev-tok|guest:/);
});

test("somebody who once walked out can still come back to the next table", async () => {
  const [a, b] = await table({ game: "damka" });
  a.emit("leaveRoom"); assert.ok(await until(() => b.over));
  join(a, { game: "damka" }); join(b, { game: "damka" });
  await until(() => a.last && a.last.phase === "play" && b.last.phase === "play");
  a.close(); await wait(150);
  const back = comeBack(a);
  assert.ok(await until(() => back.last && back.last.phase === "play"), "failed " + back.failed);
});

test("two players dropping at once do not freeze a table of four", async () => {
  const cs = await table({ game: "domino", target: 355, size: 4 }, 4);
  cs[0].close(); await wait(250); cs[1].close();
  assert.ok(await until(() => cs[2].last.paused));
  assert.ok(await until(() => !cs[2].last.paused, 4000), "the table stood paused for good");
  const back = comeBack(cs[0]);
  assert.ok(await until(() => back.last && !back.last.paused));
});

test("four at a quick table: the one who leaves is replaced", async () => {
  const cs = []; const want = { game: "joker" };
  for (let i = 0; i < 3; i++) { const c = client(); cs.push(c); join(c, want); await wait(60); }
  cs[1].emit("leaveRoom"); await wait(100);
  for (let i = 0; i < 2; i++) { const c = client(); cs.push(c); join(c, want); await wait(60); }
  assert.ok(await until(() => [0, 2, 3, 4].every((i) => cs[i].last && cs[i].last.phase === "play")), "they were stranded");
  assert.equal(new Set([0, 2, 3, 4].map((i) => cs[i].last.seat)).size, 4, "two players share a chair");
});

test("tapping twice takes one chair", async () => {
  const c = client(); join(c, { game: "domino", target: 255 }); join(c, { game: "domino", target: 255 });
  assert.ok(await until(() => c.last)); await wait(300);
  assert.equal(c.last.phase, "wait", "a player was seated opposite themselves");
  c.emit("leaveRoom");
});

test("ბურა: a call is answered before anything else is played", () => {
  const g = Bura.newGame({ variant: "5", rnd: () => 0.4 });
  assert.equal(Bura.owes(g), 0);
  Bura.call(g, 0);
  assert.equal(Bura.owes(g), 1);
  assert.equal(Bura.canLead(g, 0, [g.hands[0][0]]), false);
  assert.equal(Bura.canMalutka(g, 0), false);
  Bura.acceptCall(g, 1);
  assert.equal(Bura.owes(g), 0);
  assert.ok(Bura.canLead(g, 0, [g.hands[0][0]]));
});

test("ბურა 2v2: a malutka on cards already played loses none of them", () => {
  const g = Bura.newGame({ players: 4 }); const all = Bura.makeDeck("5");
  const suit = (s) => all.filter((c) => c[0] === s);
  const [s0, s1, s2, s3] = [0, 1, 2, 3].map(suit);
  g.trump = 3; g.deck = [];
  g.hands = [s0.slice(0, 5), s1.slice(0, 5), s2.slice(0, 5), s3.slice(0, 5)];
  Bura.lead(g, 0, [s0[0]]);
  Bura.answer(g, 1, [s1[0]]);
  assert.ok(Bura.malutka(g, 3), "out of turn, which is the rule of it");
  assert.deepEqual([0, 1, 2].map((s) => Bura.answerSize(g, s)), [4, 4, 5]);
  assert.equal(Bura.answer(g, 0, g.hands[0].slice()), -1);
  assert.equal(Bura.answer(g, 1, g.hands[1].slice()), -1);
  assert.equal(Bura.answer(g, 2, g.hands[2].slice()), 3);
  assert.equal(g.taken[3].length, 20);
});

test("ჯოკერი takes whole numbers for a trump", () => {
  const g = Joker.newGame({ variant: "nines", dealer: 3 }); Joker.deal(g);
  assert.equal(Joker.chooseTrump(g, g.turn, 1.5), false);
  assert.equal(Joker.chooseTrump(g, g.turn, "1"), false);
  assert.equal(Joker.chooseTrump(g, g.turn, 1), true);
});

test("დამკა: a queen that can go on taking lands where she can", () => {
  const g = Damka.newGame({}); g.cells = new Array(64).fill(0);
  const sq = (r, c) => r * 8 + c, foe = -g.cells.length / 64;
  g.side = 0; g.cells[sq(0, 0)] = 2;
  g.cells[sq(2, 2)] = foe; g.cells[sq(6, 2)] = foe;      // from (4,4) she goes on over (6,2)? — diagonal (5,3)
  const to = Damka.legalMoves(g).map((m) => m.to).sort((a, b) => a - b);
  assert.deepEqual(to, [sq(4, 4)]);
});
