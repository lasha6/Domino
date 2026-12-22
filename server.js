// Domino Online — server.
// Runs the SAME Ozi engine the browser uses (public/js/ozi.js) but keeps the
// authoritative game state here, so the two clients always agree and nobody can
// see the opponent's hand or fake a move.

import express from "express";
import http from "http";
import { Server } from "socket.io";
import { fileURLToPath } from "url";
import path from "path";
import crypto from "crypto";
// what the ბურა table is showing — the server draws it; no screen needs it
import * as BuraTable from "./buratable.js";
import { createRequire } from "module";

import { openStore } from "./store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const Ozi = require("./public/js/ozi.js");
// levels and the daily streak — the browser draws from this same file, so the
// bar a player watches and the number recorded here cannot drift apart
const Progress = require("./public/js/progress.js");
const Bura = require("./public/js/bura.js");
const Joker = require("./public/js/joker.js");
const Nardi = require("./public/js/nardi.js");
const Damka = require("./public/js/damka.js");


const store = await openStore();

const app = express();
const server = http.createServer(app);
// The Android app serves its pages from inside the APK, so its socket comes
// from a different origin (capacitor://localhost) than the browser's.
const io = new Server(server, { cors: { origin: "*", methods: ["GET", "POST"] } });
app.use(express.static(path.join(__dirname, "public")));

const TARGETS = [75, 175, 255, 355];   // the standard Ozi targets

/* ------------------------------------------------------------------ *
 * who is playing
 *
 * Guests are the default and need nothing. Signing in with Google is
 * optional and only does one thing so far: it proves the name, so nobody can
 * sit down wearing someone else's. Balances still live on the device — that
 * needs somewhere to store them, which is a separate step.
 *
 * The client id is read from the environment (GOOGLE_CLIENT_ID) and handed to
 * clients at /auth/config, so it is configured in one place and the installed
 * app never needs rebuilding for it. With no id set, Google sign-in is simply
 * switched off everywhere and guests are unaffected.
 * ------------------------------------------------------------------ */
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || "").trim();
let googleClient = null;
if (GOOGLE_CLIENT_ID) {
  const { OAuth2Client } = require("google-auth-library");
  googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);
  console.log("🔐 Google sign-in is on");
  /* Fetch Google's signing certificates now rather than when the first player
     needs them. Checking a token is local arithmetic once they are in hand,
     but getting them is a round trip to Google — and on a host that sleeps,
     that round trip landed on the first person to sign in after every wake.
     It is why signing in was sometimes quick and sometimes not.

     Nothing depends on this working: if it fails the certificates are fetched
     the old way, on demand. */
  googleClient.getFederatedSignonCertsAsync()
    .then(() => console.log("🔐 Google certificates ready"))
    .catch(() => {});
} else {
  console.log("👤 guests only — set GOOGLE_CLIENT_ID to offer Google sign-in");
}

/* The Android app's pages come from inside the APK, so to this server they
   arrive from another origin (https://localhost) and the browser will not hand
   the app a reply without being told it may. Socket.io was configured for that
   from the start; these plain routes were not, so the app could not read them
   and quietly decided Google sign-in was switched off.
   Nothing here is private and nothing is read from a cookie, so anyone may ask. */
app.use(["/auth/config", "/status", "/auth/claim"], (_req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  next();
});

/* ------------------------------------------------------------------ *
 * promo codes
 *
 * A code is set in the environment, never in the code, so nobody can read it
 * out of the repository. It pays once per account and is recorded on the
 * profile, so it cannot be farmed even if it leaks — and it does not exist at
 * all until a code is set.
 * ------------------------------------------------------------------ */
const GRANT_CODE = (process.env.GRANT_CODE || "").trim().toUpperCase();
const GRANT_COINS = Math.max(0, parseInt(process.env.GRANT_COINS || "10000", 10) || 0);
const GRANT_GEMS = Math.max(0, parseInt(process.env.GRANT_GEMS || "100", 10) || 0);
if (GRANT_CODE) console.log(`🎟️  a promo code is active — ${GRANT_COINS} coins + ${GRANT_GEMS} gems, once per account`);

/* ------------------------------------------------------------------ *
 * Signing in from an icon
 *
 * Google's button normally opens a POPUP and hands the credential back to the
 * page that opened it. That works in a browser tab and nowhere else: a page
 * launched from a home-screen icon runs in its own window, `window.open` there
 * hands the job to the BROWSER, and the credential comes back to a completely
 * different context — one with its own storage, which the app cannot read. The
 * player is thrown out to Google and never comes back signed in, which is
 * exactly what was reported.
 *
 * The way out is the redirect flow. Google posts the credential to us as an
 * ordinary top-level form submission, which stays inside whatever window it
 * started in, and we hand it back to the page. Two small routes:
 *
 *   POST /auth/google — Google posts here, we check it and bounce the player
 *                       back to the app carrying a one-time code
 *   GET  /auth/claim  — the page trades that code for the token, once
 *
 * The code exists because a token in a URL is a token in the browser history,
 * in the address bar and in anything that logs a referrer. The code is worth
 * nothing a minute later and nothing at all a second time.
 * ------------------------------------------------------------------ */
const CLAIM_TTL = 120000;                 // two minutes to come back and collect
const claims = new Map();                 // code -> { idToken, exp }

function newClaim(idToken) {
  const code = crypto.randomBytes(24).toString("base64url");
  claims.set(code, { idToken, exp: Date.now() + CLAIM_TTL });
  // nothing here is worth keeping: anything expired goes on the way past
  for (const [k, v] of claims) if (v.exp < Date.now()) claims.delete(k);
  return code;
}

const cookieOf = (req, name) => {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
};

app.post("/auth/google", express.urlencoded({ extended: false, limit: "8kb" }), async (req, res) => {
  const back = "/index.html";
  /* Google sends the same random value twice — once in the body and once in a
     cookie it set on its own page. Only a form that Google actually rendered
     can produce both, which is what makes a forged POST here useless. */
  const sent = req.body && req.body.g_csrf_token;
  const baked = cookieOf(req, "g_csrf_token");
  if (!sent || !baked || sent !== baked) return res.redirect(302, back + "#gauth=csrf");

  const who = await verifyGoogle(req.body && req.body.credential);
  if (!who) return res.redirect(302, back + "#gauth=bad");
  res.redirect(302, back + "#gauth=" + newClaim(req.body.credential));
});

/* One code, one token, one time. */
app.get("/auth/claim", (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  const code = String((req.query && req.query.code) || "");
  const found = claims.get(code);
  claims.delete(code);
  if (!found || found.exp < Date.now()) return res.status(404).json({ ok: false });
  res.json({ ok: true, credential: found.idToken });
});

app.get("/auth/config", (_req, res) => {
  res.json({ google: !!googleClient, clientId: GOOGLE_CLIENT_ID || null, promo: !!GRANT_CODE });
});

/* A plain answer to "is this set up properly?" — the startup log says all this,
   but reading a host's log means finding the dashboard first. Nothing secret
   goes in here: no connection string, no keys, only what is switched on. */
app.get("/status", (_req, res) => {
  const keeps = store.kind === "postgres";
  res.json({
    ok: true,
    progress: {
      where: store.kind,                       // postgres | file | memory
      survivesRedeploy: keeps,
      note: keeps
        ? "პროგრესი ბაზაშია — განახლებისას არ იკარგება"
        : store.kind === "file"
          ? "პროგრესი ფაილშია — ჰოსტინგი მას განახლებისას შლის. დააყენე DATABASE_URL"
          : "პროგრესი მეხსიერებაშია — გადატვირთვისას იკარგება. დააყენე DATABASE_URL",
    },
    googleSignIn: !!googleClient,
    upSince: new Date(startedAt).toISOString(),
  });
});
const startedAt = Date.now();

// Returns a verified identity, or null for anyone we cannot vouch for. Never
// throws: a bad token just means "play as a guest".
async function verifyGoogle(idToken) {
  if (!googleClient || typeof idToken !== "string" || idToken.length > 4096) return null;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken, audience: GOOGLE_CLIENT_ID });
    const p = ticket.getPayload();
    if (!p || !p.sub) return null;
    return { account: "google:" + p.sub, name: p.given_name || p.name || "",
             picture: typeof p.picture === "string" ? p.picture : null, verified: true };
  } catch (err) {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * rooms
 * ------------------------------------------------------------------ */
const rooms = new Map();   // roomId -> room

/* Every beat of a game — a computer's move, a clock, the next round — goes
   through here. An uncaught throw inside a timer ends the process, and with it
   every table on it; the socket handlers are guarded the same way. */
function later(fn, ms) {
  return setTimeout(() => {
    try { fn(); } catch (err) { console.error("[timer] ignored:", (err && err.stack) || err); }
  }, ms);
}

function makeCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no lookalikes
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(""); }
  while ([...rooms.values()].some((r) => r.code === c));
  return c;
}

function createRoom(target, isPrivate, size, opts) {
  const o = opts || {};
  const id = "r" + Math.random().toString(36).slice(2, 9);
  const room = {
    id, target, size: size === 4 ? 4 : 2, private: !!isPrivate,
    game: ["bura", "joker", "nardi", "damka"].includes(o.game) ? o.game : "domino",
    /* ნარდი comes in two, and they are different games; ბურა in two as well.
       Whatever the table was asked for is what it stays. */
    variant: o.game === "nardi" ? (o.variant === "short" ? "short" : "long")
      : o.game === "damka" ? ""
      : o.game === "joker" ? (o.variant === "nines" ? "nines" : "full")
      : (o.variant === "3" ? "3" : "5"),
    /* ჯოკერი is played alone or in pairs, and the two are not the same table:
       somebody who sat down to play for himself must not be put in a team. */
    teams: o.game === "joker" ? !!o.teams : false,
    openMalutka: o.openMalutka !== false,       // ბურა only: the table's agreement
    b: null,                                    // ბურა state, when that is the game
    j: null,                                    // ჯოკერი state, when that is the game
    n: null,                                    // ნარდი state
    d: null,                                    // დამკა state
    code: isPrivate ? makeCode() : null,
    players: [],           // [{id, name, seat}]
    g: null, phase: "wait", // wait | play | draw | roundEnd | over
    lastWinner: 0, log: "",
  };
  rooms.set(id, room);
  return room;
}
// A table is only the same table if the game, the length and the size all match
const waitKey = (target, size, game, variant, openMalutka, teams) =>
  (game === "bura" ? "bura:" + variant + ":" + (openMalutka ? "open" : "shut")
   /* ჯოკერი comes in four now: long or ცხრიანები, each alone or in pairs.
      Somebody who sat down for a short game must not be dealt into a long one,
      and somebody playing for himself must not find he has a partner. */
   : game === "joker" ? "joker:" + variant + ":" + (teams ? "pairs" : "solo")
   : game === "nardi" ? "nardi:" + variant          // the two ნარდი are not one game
   : game === "damka" ? "damka"
   : "domino")
  + ":" + target + ":" + size;

function roomOf(socket) {
  const id = socket.data.roomId;
  return id ? rooms.get(id) : null;
}
// Seats are handed out when the match starts (partners must sit opposite), so
// they are NOT the arrival order — always look a player up, never index by hand.
const seatOf = (room, socket) => {
  const p = room.players.find((x) => x.id === socket.id);
  return p ? p.seat : -1;
};
const at = (room, seat) => room.players.find((p) => p.seat === seat);

// Everyone still unpaired when the table fills up goes wherever there is room.
function resolveTeams(room) {
  const count = (t) => room.players.filter((p) => p.team === t).length;
  room.players.forEach((p) => { if (p.team !== 0 && p.team !== 1) p.team = count(0) < 2 ? 0 : 1; });
}
/* Does this table have partners to choose at all? Four chairs is not the
   answer on its own: ჯოკერი seats four and is usually every player for
   themselves. Asked in one place because three different files were about to
   answer it three different ways. */
const hasPairs = (room) => room.size === 4 && (room.game !== "joker" || !!room.teams);

// Partners face each other: team 0 takes seats 0 and 2, team 1 takes 1 and 3.
function assignSeats(room) {
  if (room.size === 2) { room.players.forEach((p, i) => { p.seat = i; p.team = i; }); return; }
  resolveTeams(room);
  const t0 = room.players.filter((p) => p.team === 0);
  const t1 = room.players.filter((p) => p.team === 1);
  t0.forEach((p, i) => { p.seat = i * 2; });        // 0, 2
  t1.forEach((p, i) => { p.seat = i * 2 + 1; });    // 1, 3
}

/* ------------------------------------------------------------------ *
 * the waiting room
 *
 * The same waiting room in every game that seats four: who is here, who is
 * paired with whom, and what this player may do about it. It used to be
 * written into the domino view alone, so a ბურა or ჯოკერი table showed four
 * names and no way to choose between them — and then seated partners by the
 * order people happened to arrive in, which is not a choice anybody made.
 * ------------------------------------------------------------------ */
function lobbyView(room, me, base) {
  // team sizes as they would look without me, since joining is what I am deciding
  const cnt = (t) => room.players.filter((p) => p.team === t && (!me || p.idx !== me.idx)).length;
  base.pairs = hasPairs(room);
  base.lobby = room.players.map((p) => ({
    idx: p.idx, name: p.name, team: p.team, me: !!me && p.idx === me.idx,
    verified: !!p.verified,          // signed in, so the name is really theirs
    // I can pair with them unless we're already partners, and either they
    // have a free seat beside them, or we're both free and a team is empty
    pairable: base.pairs && !!me && p.idx !== me.idx
      && !(me.team !== null && p.team === me.team)
      && ((p.team === 0 || p.team === 1) ? cnt(p.team) < 2 : (cnt(0) === 0 || cnt(1) === 0)),
  }));
  base.myTeam = me ? me.team : null;
  base.canStayAlone = base.pairs && !!me && me.team !== null;
  base.autoStartIn = room.autoStartAt ? Math.max(0, Math.round((room.autoStartAt - Date.now()) / 1000)) : null;
  return base;
}

/* ------------------------------------------------------------------ *
 * per-player view (never leaks the opponent's hand)
 * ------------------------------------------------------------------ */
function viewFor(room, seat) {
  if (room.game === "bura") return buraView(room, seat);
  if (room.game === "joker") return jokerView(room, seat);
  if (room.game === "nardi") return nardiView(room, seat);
  if (room.game === "damka") return damkaView(room, seat);
  const g = room.g;
  const me = room.players.find((p) => p.seat === seat);
  const base = {
    roomId: room.id, code: room.code, target: room.target, size: room.size,
    phase: room.phase, seat, log: room.log,
    players: room.players.map((p) => ({ name: p.name, seat: p.seat })),
    // somebody dropped: everyone sees who, and how long they have to come back
    paused: !!room.paused,
    waitingFor: room.paused ? room.players.filter((p) => p.online === false).map((p) => p.name) : [],
    resumeIn: room.resumeBy ? Math.max(0, Math.round((room.resumeBy - Date.now()) / 1000)) : null,
    roster: roster(room, seat), stake: matchStake(room),
    myLook: lookOf(room, seat),
  };
  if (!g) return lobbyView(room, me, base);
  // everyone at the table, described relative to the viewer:
  //   0 = me, 1 = next to play (left), 2 = across (partner in 2v2), 3 = right
  const seats = room.players.map((p) => ({
    seat: p.seat, name: p.name, verified: !!p.verified,
    count: g.hands[p.seat].length,
    rel: (p.seat - seat + room.size) % room.size,
    team: Ozi.teamOf(g, p.seat),
    turn: g.turn === p.seat,
    bot: !!p.bot,                       // the computer took this seat over
    away: !p.bot && p.online === false, // dropped, might still come back
    reserve: liveReserve(room, p),      // seconds banked, ticking if in overtime
  }));
  return {
    ...base,
    line: g.line, top: g.top, bottom: g.bottom, spinnerVal: g.spinnerVal,
    hand: g.hands[seat],
    seats,
    myTeam: Ozi.teamOf(g, seat),
    oppCount: room.size === 2 ? g.hands[1 - seat].length : undefined,
    handReveal: room.handReveal || null,
    boneSlots: g.boneyard.map((t) => !!t),   // which slots still hold a tile
    boneDrawable: Ozi.drawableCount(g),
    scores: g.scores, round: g.round, turn: g.turn,
    myTurn: g.turn === seat && (room.phase === "play" || room.phase === "draw"),
    moveLeft: room.moveDeadline ? Math.max(0, Math.ceil((room.moveDeadline - Date.now()) / 1000)) : null,
    overtimeLeft: room.overtimeUntil ? Math.max(0, Math.ceil((room.overtimeUntil - Date.now()) / 1000)) : null,
    bankFull: Math.round(RESERVE_START / 1000),   // so a screen knows what full looks like
    moveTime: Math.round(moveTimeOf(room) / 1000),
  };
}
function pushState(room) {
  let here = 0;
  room.players.forEach((p) => {
    const s = io.sockets.sockets.get(p.id);
    if (s) { here++; s.emit("state", viewFor(room, p.seat)); }
  });
  // a finished match with nobody looking at it is only taking up space
  if (!here && room.phase === "over") closeRoom(room);
}
/* The chair a token still holds. One question with one answer: a chair given
   up is not a chair, and a table that has finished holds nobody. It used to be
   asked in four places, and two of them took the FIRST table the token had ever
   sat at — so a player who had once walked out could never reconnect again. */
function chairOf(token) {
  if (!token || typeof token !== "string") return null;
  for (const room of rooms.values()) {
    if (room.phase === "over") continue;
    const p = room.players.find((x) => x.token === token && !x.gone);
    if (p) return { room, p };
  }
  return null;
}
function say(room, text) { room.log = text; }

/* ------------------------------------------------------------------ *
 * game flow
 * ------------------------------------------------------------------ */
/* How long a full 2v2 table is given to finish choosing partners before the
   server seats whoever has not. Settable like the other waits, so a test does
   not have to sit through fifteen seconds of it to reach the game. */
const PAIR_GRACE = +process.env.PAIR_GRACE || 15000;
/* How long the table waits, holding everything, before it decides somebody is
   away rather than blinking. The seat itself is held for as long as the table
   lives; this is only how long the OTHERS are asked to wait. Settable so the
   tests do not have to sit through a minute and a half of it. */
const RECONNECT_GRACE = +process.env.RECONNECT_GRACE || 90000;

/* The clock, and it is the same clock in all five games.

   Nobody should be able to freeze a table by putting the phone down. Every
   turn has a short countdown; running it out starts spending a bank that has
   to last the whole match, and emptying the bank ends your match there and
   then. So an opponent who never comes back costs you a few minutes, not an
   evening — which is the whole point of it.

   It began as a domino rule and stayed there for a while, on the reasoning
   that a bank of thinking time was a domino rule and inventing one for ბურა
   would be putting words in the player's mouth. The player asked for it
   everywhere (2026-08-25), for the plain reason that everywhere is where you
   can be left waiting.

   How long a MOVE is stays per game, because that was never about waiting —
   a board move is a slower thought than a card. The bank is shared, because
   patience is. */
/* Settable so the tests do not have to sit through four real minutes of
   somebody not playing, the same as RECONNECT_GRACE above. */
const RESERVE_START = +process.env.RESERVE_START || 150000;
const TIMEOUT_PENALTY = +process.env.TIMEOUT_PENALTY || 30000;
const MOVE_TIME_OVERRIDE = +process.env.MOVE_TIME || 0;

/* What the clock needs to know about a game: how long a move is, whose turn
   it is, whether the clock should be running at all, and who to ask to play
   the turn when it is not played. */
const CLOCK = {
  domino: { time: 25000,
            seat: (r) => (r.g ? r.g.turn : null),
            live: (r) => !!r.g && (r.phase === "play" || r.phase === "draw"),
            bot: (r) => botMove(r, true) },
  bura:   { time: 30000,
            seat: (r) => (r.b ? Bura.owes(r.b) : null),
            live: (r) => !!r.b && r.phase === "play",
            bot: (r) => buraBotMove(r, true) },
  joker:  { time: 30000,                        // there is a lot to read
            seat: (r) => (r.j ? r.j.turn : null),
            live: (r) => !!r.j && r.phase === "play",
            bot: (r) => jokerBotMove(r, true) },
  nardi:  { time: 40000,                        // a board move is a slower thought
            seat: (r) => (r.n ? r.n.side : null),
            live: (r) => !!r.n && r.phase !== "over" && r.phase !== "roundEnd",
            bot: (r) => nardiBotTurn(r, true) },
  damka:  { time: 40000,
            seat: (r) => (r.d ? r.d.side : null),
            live: (r) => !!r.d && r.phase !== "over" && r.phase !== "roundEnd",
            bot: (r) => damkaBotMove(r, true) },
};
const clockOf = (room) => CLOCK[room.game] || CLOCK.domino;
const moveTimeOf = (room) => MOVE_TIME_OVERRIDE || clockOf(room).time;

/* Whatever the game does next. `carryOn` inside the connection is the same
   list; this is the one the clock can reach. */
function advanceFor(room) {
  if (room.game === "bura") return buraAdvance(room);
  if (room.game === "joker") return jokerAdvance(room);
  if (room.game === "nardi") return nardiAdvance(room);
  if (room.game === "damka") return damkaAdvance(room);
  return advance(room);
}

function closeRoom(room) {
  room.players.forEach((p) => clearTimeout(p.dropTimer));
  [room.botTimer, room.moveTimer, room.offerTimer, room.nStuckTimer, room.nBotTimer]
    .concat(room.openTimers || []).forEach(clearTimeout);
  clearAuto(room);
  rooms.delete(room.id);
}

// The table only waits for players who might still come back — a seat the
// computer has taken over is never waited for.
function refreshPause(room) {
  const missing = room.players.filter((p) => !p.bot && p.online === false);
  room.paused = missing.length > 0;
  if (!room.paused) room.resumeBy = null;
}

// A player is gone for good. In 2v2 their partner keeps playing and the
// computer takes over the empty seat — the match only ends when a whole side
// has walked away (in 1v1 that is just the one player).
/* A match is over when there is nobody left to play it FOR — which is not the
   same question in every game. Domino and ბურა are played by sides, so a side
   that is all computer ends it. ჯოკერი has no sides: everyone plays for
   themselves, and a table with three people at it is still a table. Counting
   seats as sides there ended the match the moment one player walked out, for
   the three who had not.

   Asked WITHOUT giving the chair up, because the answer decides whether the
   chair should be given up at all: emptying it first throws away the socket,
   and then the player it happened to cannot be told why their match ended. */
function wouldDie(room, p) {
  const bot = (x) => x === p || x.bot;
  return room.game === "joker"
    ? room.players.every(bot)
    : [0, 1].some((t) => {
        const side = room.players.filter((x) => x.team === t);
        return side.length > 0 && side.every(bot);
      });
}

function abandonSeat(room, p) {
  const dead = wouldDie(room, p);
  p.bot = true; p.online = false; p.id = null;
  if (dead) return { dead: true };
  say(room, `${p.name} გავიდა — მის ქვებს კომპიუტერი აგრძელებს`);
  refreshPause(room);
  return { dead: false };
}

// Play a turn for a seat the computer has taken over — or, with `force`, for a
// player whose turn clock ran out.
function botMove(room, force) {
  if (!rooms.has(room.id) || room.paused || !room.g) return;
  const g = room.g;
  const p = at(room, g.turn);
  if (!p || (!p.bot && !force)) return;
  if (room.phase === "draw") {
    const i = Ozi.randomBoneSlot(g);
    if (i >= 0 && Ozi.drawSlot(g, g.turn, i)) say(room, `${p.name} აიღო ბაზრიდან`);
    return advance(room);
  }
  const m = Ozi.aiChoose(g, g.turn);
  if (!m) return advance(room);
  const pts = Ozi.applyMove(g, g.turn, m.tile, m.side);
  g.passes = 0;
  say(room, `${p.name}: [${m.tile[0]}–${m.tile[1]}]` + (pts ? ` — +${pts} ქულა!` : ""));
  if (g.hands[g.turn].length === 0) return endRound(room, g.turn);
  g.turn = nextSeat(room, g.turn);
  advance(room);
}
function botMaybe(room) {
  const p = at(room, room.g.turn);
  if (!p || !p.bot) { armClock(room); return; }
  clearClock(room);
  clearTimeout(room.botTimer);
  room.botTimer = later(() => botMove(room), 900);   // a beat, so it reads
}

/* ---------------- the turn clock ----------------
   Two clocks, both visible to the players. The turn clock runs first; when it
   runs out the player's bank starts draining in real time, and they are only
   charged for the seconds they actually use. The computer steps in once the
   overtime window is spent, and an empty bank loses the match. */
function clearClock(room) {
  if (room.moveTimer) { clearTimeout(room.moveTimer); room.moveTimer = null; }
  room.moveDeadline = null; room.overtimeStart = null; room.overtimeUntil = null;
}
/* Whose clock is running. Board games hand the seat in, because there the turn
   has already moved on by the time this is called. */
function onClock(room, seat) {
  const c = clockOf(room);
  const s = seat === undefined || seat === null ? c.seat(room) : seat;
  return s == null ? null : at(room, s);
}
function armClock(room, seat, ms) {
  clearClock(room);
  if (room.paused || !clockOf(room).live(room)) return;
  const p = onClock(room, seat);
  if (!p || p.bot) return;                       // the computer needs no clock
  room.clockSeat = p.seat;
  const time = ms == null ? moveTimeOf(room) : Math.max(0, ms);
  room.moveDeadline = Date.now() + time;
  room.moveTimer = later(() => startOvertime(room), time);
}
// turn clock spent — start eating the bank, but the player may still move
function startOvertime(room) {
  if (!rooms.has(room.id) || room.paused || !clockOf(room).live(room)) return;
  const p = onClock(room, room.clockSeat);
  if (!p || p.bot) return;
  const window = Math.min(TIMEOUT_PENALTY, p.reserve || 0);
  room.moveDeadline = null;
  room.overtimeStart = Date.now();
  room.overtimeUntil = Date.now() + window;
  say(room, `${p.name} — სვლის დრო გავიდა, მარაგი იხარჯება`);
  pushState(room);
  room.moveTimer = later(() => onOvertimeEnd(room), window);
}
/* Charge the bank for the overtime actually used. A player pays for the time
   they took, not for the window they were given — which is the difference
   between a clock and a fine. */
function spendOvertime(room) {
  if (!room.overtimeStart) return;
  const p = onClock(room, room.clockSeat);
  if (p && !p.bot) p.reserve = Math.max(0, (p.reserve || 0) - (Date.now() - room.overtimeStart));
  room.overtimeStart = null; room.overtimeUntil = null;
}
/* A player did something on their turn. They pay for the seconds of the bank
   they actually used, not for the window they were handed — which is the
   difference between a clock and a fine. Called by every handler that IS a
   turn, and only once the engine has TAKEN the move: a refused one stopped the
   drain too, so a player could sit all evening by sending nonsense. */
function acted(room) {
  if (room && room.overtimeStart) spendOvertime(room);
}

function onOvertimeEnd(room) {
  if (!rooms.has(room.id) || room.paused || !clockOf(room).live(room)) return;
  const p = onClock(room, room.clockSeat);
  if (!p || p.bot) return;
  spendOvertime(room);
  if ((p.reserve || 0) <= 0) return outOfTime(room, p);
  say(room, `${p.name} — დრო გავიდა, კომპიუტერმა ითამაშა`);
  clockOf(room).bot(room);
}

/* The bank is empty.

   Running out of time is treated exactly as walking out, and that is on
   purpose: the consequence a player agreed to when they sat down is the same
   one, and the machinery for it is already right in every game. The seat goes
   to the computer, the loss is written down THIS SECOND rather than whenever
   the others get round to finishing, and whether the match ends depends on
   whether there is anybody left to play it for — which is not the same
   question in ჯოკერი, where three people at a table are still a table. */
function outOfTime(room, p) {
  say(room, `${p.name} — დრო ამოიწურა`);
  clearClock(room);
  p.gone = true;                  // the chair is not held for somebody who lost it
  awardMatch(room, p, false);
  /* Asked before the chair is emptied. abandonSeat clears the socket, and a
     player told nothing about why their match ended is a player who thinks
     the app broke. */
  if (wouldDie(room, p)) return endMatchByTimeout(room, p);
  const board = room.g || room.b || room.j;
  const sock = io.sockets.sockets.get(p.id);
  abandonSeat(room, p);
  if (sock) {
    sock.data.roomId = null; sock.leave(room.id);
    sock.emit("matchOver", {
      youWon: false, scores: board ? board.scores : null, myTeam: p.team,
      target: room.target, size: room.size,
      progress: p.profile ? summarise(p.profile) : null,
      settled: p.lastSettle || null, rating: p.lastRating || null, earned: p.lastEarned || [],
      reason: "time", who: p.name });
    p.lastEarned = [];
  }
  pushState(room);
  advanceFor(room);
}

// what a player's bank reads right now, including any overtime ticking away
function liveReserve(room, p) {
  let r = p.reserve || 0;
  if (room.overtimeStart && onClock(room, room.clockSeat) === p) {
    r = Math.max(0, r - (Date.now() - room.overtimeStart));
  }
  return Math.max(0, Math.round(r / 1000));
}
function endMatchByTimeout(room, loser) {
  clearClock(room); clearTimeout(room.botTimer);
  room.phase = "over"; room.paused = false;
  const board = room.g || room.b || room.j || room.n || room.d;
  room.players.forEach((o) => {
    /* Everyone else is settled here; the one who ran out was booked the
       moment the bank emptied, and awardMatch refuses to write the same
       match down twice. */
    const won = room.game === "joker" ? o !== loser : o.team !== loser.team;
    awardMatch(room, o, won);
    const s = io.sockets.sockets.get(o.id);
    if (s) s.emit("matchOver", {
      youWon: won,
      scores: board ? board.scores : null, myTeam: o.team,
      target: room.target, size: room.size,
      progress: o.profile ? summarise(o.profile) : null,
      settled: o.lastSettle || null, rating: o.lastRating || null, earned: o.lastEarned || [],
      reason: "time", who: loser.name });
    o.lastEarned = [];
  });
  pushState(room);
}

function clearAuto(room) {
  if (room.autoTimer) { clearTimeout(room.autoTimer); room.autoTimer = null; }
  room.autoStartAt = null;
}

// Start once the table is full. In 2v2 we wait for both pairs to be settled,
// but only for a short grace period so an undecided player can't stall everyone.
/* ------------------------------------------------------------------ *
 * ბურა
 *
 * The same rooms, seating, reconnect and profile machinery as domino; only the
 * game inside is different. The engine is the very file the browser loads, so
 * neither side can count differently, and the hand a player holds is the one
 * thing never sent to anybody else.
 *
 * The clock is the shared one — see CLOCK near the top. It used to be a
 * single thirty seconds here, with the computer playing for whoever let it
 * run out and no bank behind it; that meant a player who walked away was
 * never actually out, and the table went on being theirs.
 * ------------------------------------------------------------------ */
const BURA_NEXT_ROUND = 4000;

function startBura(room) {
  // a fresh match to write down, and a full bank of thinking time to spend
  room.players.forEach((p) => { p.settled = false; p.reserve = RESERVE_START; });
  clearAuto(room);
  // partners sit across, so a side is every other chair round the table —
  // and WHO is partners with whom was decided in the waiting room
  assignSeats(room);
  room.b = Bura.newGame({ variant: room.variant, target: room.target, players: room.size,
                          openMalutka: room.openMalutka !== false });
  room.phase = "play";
  say(room, "დაიწყო — " + (room.variant === "3" ? "სამკარტა" : "ხუთკარტა"));
  buraAdvance(room);
}

const clearBuraClock = clearClock;
const armBuraClock = armClock;

// The computer plays for a seat nobody is filling — someone who left, or who
// let the clock run out.
function buraBotMove(room, force) {
  if (!rooms.has(room.id) || room.paused || !room.b || room.phase !== "play") return;
  const b = room.b, seat = Bura.owes(b);
  const p = at(room, seat);
  if (!p || (!p.bot && !force)) return;
  /* A call is a question, and it is answered before anything else is played —
     by the same measure the practice screen's computer goes by. */
  if (b.bid.pending) {
    if (b.bid.pending.level <= 2) { Bura.acceptCall(b, seat); say(room, p.name + " მიიღო"); buraAdvance(room); }
    else { Bura.concede(b, seat); say(room, p.name + " დათმო"); buraRoundOver(room); }
    return;
  }
  if (!b.lead) {
    // a whole hand of one suit goes down as one, ბურა included
    if (Bura.canMalutka(b, seat) && Bura.malutka(b, seat)) {
      startBuraTrick(room, b.lead.cards.slice(), b.lead.seat);
      say(room, p.name + (b.lead.bura ? " — ბურა!" : " — მალუტკა!"));
      buraAdvance(room);
      return;
    }
    const cards = Bura.aiLead(b, seat);
    Bura.lead(b, seat, cards);
    startBuraTrick(room, b.lead.cards.slice(), b.lead.seat);
    say(room, p.name + " ჩამოვიდა " + cards.length + " კარტით");
  } else {
    const cards = Bura.aiAnswer(b, seat);
    const already = Bura.committed(b, seat);
    const took = Bura.answer(b, seat, cards);
    recordBuraAnswer(room, seat, already.concat(cards), already.length, took);
    if (took !== -1) say(room, took === seat ? p.name + " გაჭრა" : p.name + " ვერ გაჭრა");
  }
  buraAdvance(room);
}
function buraMaybeBot(room) {
  const b = room.b, p = at(room, Bura.owes(b));
  /* Somebody whose whole answer is already on the table — a malutka landed on
     cards they had played — has nothing left to decide, so it goes in by itself. */
  const allDown = !b.bid.pending && b.lead && Bura.answerSize(b, b.turn) === 0;
  if (p && (p.bot || allDown)) later(() => buraBotMove(room, allDown), 900);
}

/* What the table last saw. Kept on the room so everyone is shown the same
   trick, and so a card thrown face down stays face down for all of them.
   With four players the trick goes round, so the answers are a list. */
function startBuraTrick(room, led, leadSeat) {
  const b = room.b;
  const committed = b ? Bura.allCommitted(b) : null;
  room.lastTrick = BuraTable.startTrick(led, leadSeat, committed);
}
function recordBuraAnswer(room, seat, cards, alreadyOpen, took) {
  // a card already led is one everyone has seen; it stays face up
  BuraTable.addAnswer(room.lastTrick, seat, cards, alreadyOpen || 0);
  if (took === -1) return;                       // still going round the table
  BuraTable.settle(room.lastTrick, took,
                   room.variant === "3" && took === room.lastTrick.leadSeat);
}

function buraAdvance(room) {
  refreshPause(room);
  clearBuraClock(room);
  if (room.paused) { pushState(room); return; }
  if (room.b.phase !== "play") { buraRoundOver(room); return; }
  armBuraClock(room);
  buraMaybeBot(room);
  pushState(room);
}

function buraRoundOver(room) {
  const b = room.b;
  clearBuraClock(room);
  const standing = Bura.roundStanding(b);
  room.reveal = {
    points: standing,
    winner: b.roundWinner,
    worth: b.roundWorth || 0,
    why: b.log || "",
  };
  if (b.phase === "over") {
    room.phase = "over";
    const champ = b.matchWinner;
    room.players.forEach((p) => {
      const s = io.sockets.sockets.get(p.id);
      const won = p.team === champ;
      awardMatch(room, p, won);
      if (s) s.emit("matchOver", {
        youWon: won, scores: b.scores, myTeam: p.team, target: b.target, size: room.size,
        progress: p.profile ? summarise(p.profile) : null,
        settled: p.lastSettle || null, rating: p.lastRating || null, earned: p.lastEarned || [],
      });
      p.lastEarned = [];
    });
    pushState(room);
    return;
  }
  room.phase = "roundEnd";
  pushState(room);
  later(function () {
    if (!rooms.has(room.id) || room.phase !== "roundEnd") return;
    if (room.paused) { room.pendingNextRound = true; return; }
    Bura.nextRound(room.b);
    room.lastTrick = null;
    room.reveal = null;
    room.phase = "play";
    buraAdvance(room);
  }, BURA_NEXT_ROUND);
}

/* What one player may see: their own hand, how many the other is holding, and
   nothing more — no opponent cards, and no running count of taken points,
   because working that out by eye is the whole of ვარ. */
function buraView(room, seat) {
  const b = room.b;
  const me = room.players.find(function (p) { return p.seat === seat; });
  const base = {
    game: "bura", variant: room.variant,
    roomId: room.id, code: room.code, target: room.target, size: room.size,
    phase: room.phase, seat, log: room.log,
    paused: !!room.paused,
    waitingFor: room.paused ? room.players.filter(function (p) { return p.online === false; })
                                          .map(function (p) { return p.name; }) : [],
    resumeIn: room.resumeBy ? Math.max(0, Math.round((room.resumeBy - Date.now()) / 1000)) : null,
    roster: roster(room, seat), stake: matchStake(room),
    myLook: lookOf(room, seat),
  };
  if (!b) return lobbyView(room, me, base);
  /* Everyone else at the table, in clockwise order starting from the player
     themselves, so a screen can seat them without knowing the seat numbers:
     "left" is the next chair round, "across" is the partner, "right" is the
     one before. With two players there is only "across". */
  const REL = room.size === 4 ? ["me", "left", "across", "right"] : ["me", "across"];
  const table = [];
  for (let i = 0; i < room.size; i++) {
    const st = (seat + i) % room.size;
    const q = at(room, st) || {};
    table.push({ seat: st, rel: REL[i], name: q.name || "მოწინააღმდეგე",
                 bot: !!q.bot, verified: !!q.verified, team: st % 2,
                 cards: b.hands[st] ? b.hands[st].length : 0,
                 partner: room.size === 4 && st % 2 === seat % 2 && st !== seat });
  }
  const other = (seat + (room.size === 4 ? 2 : 1)) % room.size;
  const opp = at(room, other) || {};
  return Object.assign({}, base, {
    hand: b.hands[seat],
    table, myTeam: seat % 2,
    oppCount: b.hands[other].length,
    oppName: opp.name || "მოწინააღმდეგე",
    oppBot: !!opp.bot,
    trump: b.trump, trumpCard: b.trumpCard, deck: b.deck.length,
    lead: b.lead ? { seat: b.lead.seat, cards: b.lead.cards } : null,
    answerSize: b.lead ? Bura.answerSize(b, seat) : 0,
    lastTrick: room.lastTrick || null,
    scores: b.scores, round: b.round, turn: Bura.owes(b),
    myTurn: b.turn === seat && room.phase === "play" && !b.bid.pending,
    worth: Bura.callValue(b.bid.level),
    bid: b.bid,
    canCall: Bura.canCall(b, seat) ? Bura.CALLS[b.bid.level] : null,
    canVar: Bura.canSayVar(b, seat),
    canMalutka: Bura.canMalutka(b, seat),
    canBura: Bura.isBura(b, seat),
    roundWinner: b.roundWinner,
    reveal: room.reveal || null,      // only ever set once a round has ended
    moveLeft: room.moveDeadline ? Math.max(0, Math.ceil((room.moveDeadline - Date.now()) / 1000)) : null,
    overtimeLeft: room.overtimeUntil ? Math.max(0, Math.ceil((room.overtimeUntil - Date.now()) / 1000)) : null,
    bankFull: Math.round(RESERVE_START / 1000),   // so a screen knows what full looks like
    moveTime: Math.round(moveTimeOf(room) / 1000),
  });
}


/* ==================================================================
   ნარდი and დამკა online — one against one, on a board both players
   can see in full.

   These two are simpler than the card games in the one way that matters: there
   is nothing to hide. A card table's view exists to keep the opponent's hand
   secret; a board is a board, and both players are looking at the same thing.
   So the view is the state, and the server's job is only to be the one that
   decides — every move is checked by the engine before anything changes, and
   the dice are thrown here, never by a client that could be asked to throw
   again until it liked the answer.
   ================================================================== */
const BOARD_BOT_PAUSE = 700;        // how long the computer appears to think
const STUCK_PAUSE = 1200;           // long enough to see WHY the turn ended
const DICE_LOOK = 2000;             // the throw falls for a second, then is read for one

/* The board games hand the seat in, because by the time the clock is armed
   the engine's own idea of whose turn it is has already moved on. */
const clearBoardClock = clearClock;
const armBoardClock = armClock;

/* ---------------- ნარდი ---------------- */

function startNardi(room) {
  room.players.forEach((p, i) => {
    p.seat = i; p.team = i; p.settled = false; p.reserve = RESERVE_START;
  });
  clearAuto(room);
  room.n = Nardi.newGame({ variant: room.variant, target: room.target, opening: true });
  room.nHist = [];
  /* The cube starts at one and belongs to nobody, so either player may offer
     the first double; after that only whoever took the last one may offer
     again. Eight is as far as it goes — past that a bad roll costs more coins
     than a player can have. */
  room.stakeMul = 1; room.cubeOwner = null; room.offer = null;
  room.phase = "play";
  say(room, room.variant === "short" ? "კლასიკური ნარდი" : "გრძელი ნარდი");
  nardiAdvance(room);
}

/* Refusing a double is walking away from the match at the price it has
   reached. It is not the same as somebody dropping off the network: here we
   know exactly who gave up, so the win goes to the other chair rather than to
   everyone who happened to still be connected. */
function resignMatch(room, seat) {
  room.phase = "over"; room.paused = false;
  clearBoardClock(room);
  room.offer = null;
  room.players.forEach((o) => {
    const won = o.seat !== seat;
    awardMatch(room, o, won);
    const s2 = io.sockets.sockets.get(o.id);
    if (!s2) return;
    s2.emit("matchOver", {
      youWon: won, scores: room.n ? room.n.scores.slice() : null,
      myTeam: o.team, target: room.target, size: room.size,
      progress: o.profile ? summarise(o.profile) : null,
      settled: o.lastSettle || null, rating: o.lastRating || null, earned: o.lastEarned || [], resigned: true,
    });
    o.lastEarned = [];
  });
  pushState(room);
}

/* A throw the board will not take. The dice are shown first and the turn is
   given up a moment later — ending it the instant they land would take the
   dice off the table before the player had seen what they rolled, and the
   turn would appear to have been skipped for no reason.

   The pause is why this is not simply a line inside nardiAdvance: it has to
   push a state, wait, and then advance. */
const nardiUndos = (room) => (room.nHist || []).filter((h) => !h.forced).length;
function nardiStuck(room, spent) {
  const n = room.n;
  if (!n || !Nardi.stuck(n)) return false;
  n.log = "სვლა აღარ არის";
  // an undo from here goes on with the time that was left, not with a new turn's
  room.clockLeft = room.moveDeadline ? room.moveDeadline - Date.now() : 0;
  if (spent) spendOvertime(room);
  clearBoardClock(room);            // nobody's clock runs on a turn nobody can take
  pushState(room);
  clearTimeout(room.nStuckTimer);
  room.nStuckTimer = later(() => {
    if (!rooms.has(room.id) || room.paused || !room.n) return;
    if (!Nardi.stuck(room.n)) return;      // a resume or an undo got there first
    Nardi.endTurn(room.n);
    nardiAdvance(room);
  }, STUCK_PAUSE);
  return true;
}

function nardiAdvance(room) {
  refreshPause(room);
  clearBoardClock(room);
  /* Whatever brought us here ended a turn, so there is nothing left to take
     back. A player must never be able to undo into the turn before their own. */
  room.nHist = [];
  if (room.paused) { pushState(room); return; }
  const n = room.n;
  if (n.phase === "over") { nardiMatchOver(room); return; }
  if (n.phase === "roundOver") { nardiRoundOver(room); return; }
  if (room.offer) { pushState(room); return; }   // nobody's clock runs on a question
  /* The opening throw is not a turn: it belongs to both players at once, so
     there is no single clock to arm and no side whose move is late. */
  if (n.phase === "opening") { nardiMaybeOpen(room); pushState(room); return; }
  /* Asked here rather than only after a move, which is where it used to be:
     a throw with nowhere to go at all never reaches a move, so the turn simply
     sat there with two dice on the table and no way to give it up. */
  if (nardiStuck(room)) return;
  armBoardClock(room, n.turn === undefined ? n.side : n.side);
  nardiMaybeBot(room);
  pushState(room);
}

/* The computer plays a whole turn for a seat nobody is filling — someone who
   left, or whose clock ran out. It rolls if it has to, then plays the turn the
   engine likes best, one move at a time so the other player can watch. */
function nardiBotTurn(room, force) {
  if (!rooms.has(room.id) || room.paused || !room.n) return;
  clearTimeout(room.nBotTimer);
  const n = room.n;
  if (n.phase === "over" || n.phase === "roundOver") return;
  const p = at(room, n.side);
  if (!p || (!p.bot && !force)) return;
  clearBoardClock(room);

  if (n.phase === "roll") {
    Nardi.roll(n);
    pushState(room);
    if (n.phase !== "move") { later(() => nardiAdvance(room), BOARD_BOT_PAUSE); return; }
    /* The computer gets stuck the same way a person does, and the person on
       the other side of the table is owed the same moment to see why the turn
       went past them. */
    if (nardiStuck(room)) return;
    /* The dice are thrown on the other player's screen and have to land and be
       read there before anything is done with them. */
    clearTimeout(room.nBotTimer);
    room.nBotTimer = later(() => { if (room.n === n) nardiBotTurn(room, force); }, DICE_LOOK);
    return;
  }
  if (n.phase !== "move") return;
  const plan = Nardi.bestTurn(n);
  const side = n.side;
  let k = 0;
  (function next() {
    if (!rooms.has(room.id) || room.paused) return;
    if (!plan[k] || n.phase !== "move" || n.side !== side) {
      if (n.phase === "move" && n.side === side) Nardi.endTurn(n);
      nardiAdvance(room);
      return;
    }
    const m = plan[k++];
    Nardi.move(n, m.from, m.die);
    pushState(room);
    if (n.phase !== "move") { nardiAdvance(room); return; }
    later(next, 420);
  })();
}
function nardiMaybeBot(room) {
  const p = at(room, room.n.side);
  if (p && p.bot) later(() => nardiBotTurn(room), BOARD_BOT_PAUSE);
}

/* A seat nobody is filling still has to throw its opening die, or the match
   never starts. Both seats are checked, because the ceremony is not one
   player's turn — it is both of them at once. */
function nardiMaybeOpen(room) {
  const n = room.n;
  if (!n || n.phase !== "opening") return;
  // a die thrown on a tie must not be answered by the throw before it
  (room.openTimers || []).forEach(clearTimeout);
  room.openTimers = [];
  room.players.forEach((p) => {
    if (!Nardi.owesOpening(n, p.seat)) return;
    /* The turn clock does not fit here: the opening belongs to both players
       at once, so there is no single seat whose time is running. It still has
       to be answered, though — two people who both wait leave the table stuck
       before the match has begun, which is the very thing the clock is for.

       Throwing it for them costs nobody anything. An opening die has no
       decision in it: nothing about the game changes depending on when you
       press it, which is exactly why it can be pressed for you. */
    const wait = p.bot ? BOARD_BOT_PAUSE : moveTimeOf(room);
    room.openTimers.push(later(() => {
      if (!rooms.has(room.id) || !room.n || room.n.phase !== "opening") return;
      if (room.paused || !Nardi.owesOpening(room.n, p.seat)) return;
      Nardi.openRoll(room.n, p.seat);
      nardiAdvance(room);
    }, wait));
  });
}

function nardiRoundOver(room) {
  clearBoardClock(room);
  const n = room.n;
  room.phase = "roundEnd";
  room.reveal = { winner: n.roundWinner, worth: n.roundWorth, why: n.log || "" };
  say(room, n.log || "");
  pushState(room);
  later(() => {
    if (!rooms.has(room.id) || room.phase !== "roundEnd") return;
    if (room.paused) { room.pendingNextRound = true; return; }
    Nardi.nextRound(n);
    room.reveal = null;
    room.phase = "play";
    nardiAdvance(room);
  }, 3200);
}

function nardiMatchOver(room) {
  clearBoardClock(room);
  room.phase = "over";
  const n = room.n;
  room.reveal = { winner: n.roundWinner, worth: n.roundWorth, why: n.log || "" };
  room.players.forEach((p) => {
    const won = p.seat === n.matchWinner;
    awardMatch(room, p, won);
    const s = io.sockets.sockets.get(p.id);
    if (s) s.emit("matchOver", {
      youWon: won, scores: n.scores, myTeam: p.seat, target: n.target, size: room.size,
      progress: p.profile ? summarise(p.profile) : null,
      settled: p.lastSettle || null, rating: p.lastRating || null, earned: p.lastEarned || [],
    });
    p.lastEarned = [];
  });
  pushState(room);
}

/* Both players see the whole board — there is nothing on it to hide. What the
   view adds is who you are, whose turn it is and how long they have. */
function nardiView(room, seat) {
  const n = room.n;
  const me = room.players.find((p) => p.seat === seat);
  const base = {
    game: "nardi", variant: room.variant,
    roomId: room.id, code: room.code, target: room.target, size: room.size,
    phase: room.phase, seat, log: room.log,
    paused: !!room.paused,
    waitingFor: room.paused ? room.players.filter((p) => p.online === false).map((p) => p.name) : [],
    resumeIn: room.resumeBy ? Math.max(0, Math.round((room.resumeBy - Date.now()) / 1000)) : null,
    roster: roster(room, seat), stake: matchStake(room),
    myLook: lookOf(room, seat),
  };
  if (!n) return lobbyView(room, me, base);
  const other = room.players.find((p) => p.seat !== seat) || {};
  return Object.assign({}, base, {
    pts: n.pts.slice(), bar: n.bar.slice(), off: n.off.slice(),
    undo: nardiUndos(room),
    stakeMul: room.stakeMul || 1,
    offer: room.offer ? { by: room.offer.by, to: room.offer.to,
                          value: (room.stakeMul || 1) * 2 } : null,
    mayDouble: !room.offer && !room.offerLapsed && n.phase === "roll" && n.side === seat &&
               (room.stakeMul || 1) < 8 &&
               (room.cubeOwner === null || room.cubeOwner === seat),
    side: n.side, dice: n.dice ? n.dice.slice() : null, left: n.left.slice(),
    nphase: n.phase,
    /* One die each to see who opens. Both are public the moment they land —
       there is nothing secret about them and each player has to watch the
       other's fall. */
    opening: n.opening ? n.opening.slice() : [null, null],
    openingTied: !!n.openingTied,
    myTurn: n.side === seat && (n.phase === "roll" || n.phase === "move") && !room.paused,
    scores: n.scores.slice(), round: n.round,
    oppName: other.name || "მოწინააღმდეგე",
    oppBot: !!other.bot, oppVerified: !!other.verified,
    /* Enough to put a face and a rank on the other chair. Their purse is not
       sent: it is nobody else's business, and nothing here needs it. */
    myPic: me && me.profile ? (me.profile.picture || null) : null,
    myLevel: me && me.profile ? Progress.levelFromXp(me.profile.xp).level : null,
    myCoins: me && me.profile ? me.profile.coins : null,
    oppPic: other.profile ? (other.profile.picture || null) : null,
    oppLevel: other.profile ? Progress.levelFromXp(other.profile.xp).level : null,
    reveal: room.reveal || null,
    moveLeft: room.moveDeadline ? Math.max(0, Math.ceil((room.moveDeadline - Date.now()) / 1000)) : null,
    overtimeLeft: room.overtimeUntil ? Math.max(0, Math.ceil((room.overtimeUntil - Date.now()) / 1000)) : null,
    bankFull: Math.round(RESERVE_START / 1000),   // so a screen knows what full looks like
    moveTime: Math.round(moveTimeOf(room) / 1000),
  });
}

/* ---------------- დამკა ---------------- */

function startDamka(room) {
  room.players.forEach((p, i) => {
    p.seat = i; p.team = i; p.settled = false; p.reserve = RESERVE_START;
  });
  clearAuto(room);
  room.d = Damka.newGame({});
  room.phase = "play";
  say(room, "დაიწყო");
  damkaAdvance(room);
}

function damkaAdvance(room) {
  refreshPause(room);
  clearBoardClock(room);
  if (room.paused) { pushState(room); return; }
  if (room.d.phase === "over") { damkaOver(room); return; }
  armBoardClock(room, room.d.side);
  damkaMaybeBot(room);
  pushState(room);
}

function damkaBotMove(room, force) {
  if (!rooms.has(room.id) || room.paused || !room.d || room.d.phase === "over") return;
  const d = room.d;
  const p = at(room, d.side);
  if (!p || (!p.bot && !force)) return;
  clearBoardClock(room);
  const side = d.side;
  (function step() {
    if (!rooms.has(room.id) || room.paused) return;
    if (d.phase === "over") { damkaAdvance(room); return; }
    if (d.side !== side) { damkaAdvance(room); return; }
    const mv = Damka.bestMove(d, 3);
    if (!mv) { damkaAdvance(room); return; }
    Damka.move(d, mv.from, mv.to);
    pushState(room);
    if (d.phase === "over" || d.side !== side) { damkaAdvance(room); return; }
    later(step, 420);         // a jump that goes on is still the same turn
  })();
}
function damkaMaybeBot(room) {
  const p = at(room, room.d.side);
  if (p && p.bot) later(() => damkaBotMove(room), BOARD_BOT_PAUSE);
}

function damkaOver(room) {
  clearBoardClock(room);
  room.phase = "over";
  const d = room.d;
  room.players.forEach((p) => {
    const won = d.winner === p.seat;
    // a draw is written down as a match played and not won by either
    awardMatch(room, p, d.winner === null ? null : won);
    const s = io.sockets.sockets.get(p.id);
    if (s) s.emit("matchOver", {
      youWon: won, scores: null, myTeam: p.seat, target: 0, size: room.size,
      draw: d.winner === null,
      progress: p.profile ? summarise(p.profile) : null,
      settled: p.lastSettle || null, rating: p.lastRating || null, earned: p.lastEarned || [],
    });
    p.lastEarned = [];
  });
  pushState(room);
}

function damkaView(room, seat) {
  const d = room.d;
  const me = room.players.find((p) => p.seat === seat);
  const base = {
    game: "damka",
    roomId: room.id, code: room.code, size: room.size,
    phase: room.phase, seat, log: room.log,
    paused: !!room.paused,
    waitingFor: room.paused ? room.players.filter((p) => p.online === false).map((p) => p.name) : [],
    resumeIn: room.resumeBy ? Math.max(0, Math.round((room.resumeBy - Date.now()) / 1000)) : null,
    roster: roster(room, seat), stake: matchStake(room),
    myLook: lookOf(room, seat),
  };
  if (!d) return lobbyView(room, me, base);
  const other = room.players.find((p) => p.seat !== seat) || {};
  return Object.assign({}, base, {
    cells: d.cells.slice(),
    side: d.side, mustFrom: d.mustFrom,
    pending: d.pending.map((x) => x.sq),
    dphase: d.phase, winner: d.winner,
    myTurn: d.side === seat && d.phase === "move" && !room.paused,
    counts: [Damka.count(d, 0), Damka.count(d, 1)],
    oppName: other.name || "მოწინააღმდეგე",
    oppBot: !!other.bot, oppVerified: !!other.verified,
    myPic: me && me.profile ? (me.profile.picture || null) : null,
    myLevel: me && me.profile ? Progress.levelFromXp(me.profile.xp).level : null,
    myCoins: me && me.profile ? me.profile.coins : null,
    oppPic: other.profile ? (other.profile.picture || null) : null,
    oppLevel: other.profile ? Progress.levelFromXp(other.profile.xp).level : null,
    moveLeft: room.moveDeadline ? Math.max(0, Math.ceil((room.moveDeadline - Date.now()) / 1000)) : null,
    overtimeLeft: room.overtimeUntil ? Math.max(0, Math.ceil((room.overtimeUntil - Date.now()) / 1000)) : null,
    bankFull: Math.round(RESERVE_START / 1000),   // so a screen knows what full looks like
    moveTime: Math.round(moveTimeOf(room) / 1000),
  });
}


/* ==================================================================
   ჯოკერი online — four players, nobody paired, everyone for themselves.

   Same shape as the ბურა table: the server holds the game and checks every
   move, and each player is sent their own hand and nothing of anybody else's.
   The engine is the one the practice screen uses, so the rules cannot drift
   between playing a computer and playing people.
   ================================================================== */

function startJoker(room) {
  // a fresh match to write down, and a full bank of thinking time to spend
  room.players.forEach((p) => { p.settled = false; p.reserve = RESERVE_START; });
  clearAuto(room);
  /* Alone, a seat is its own team and the order people arrived in is as good
     as any. In pairs it is not: partners sit opposite, and which two those
     are is what the waiting room was for. */
  if (room.teams) assignSeats(room);
  else room.players.forEach((p, i) => { p.seat = i; p.team = i; });
  room.j = Joker.newGame({
    dealer: room.size - 1,                 // so seat 0 calls first
    variant: room.variant === "nines" ? "nines" : "full",
    teams: !!room.teams,
  });
  Joker.deal(room.j);
  room.phase = "play";
  say(room, "დაიწყო — " + Joker.handsIn(room.j) + " ხელი");
  jokerAdvance(room);
}

const clearJokerClock = clearClock;
const armJokerClock = armClock;

/* The computer, for an empty chair or for somebody who ran out of time. It
   plays the engine's own choice, which is the same one the practice screen
   uses — nothing here knows anything a player would not. */
function jokerBotMove(room, force) {
  if (!rooms.has(room.id) || room.paused || !room.j || room.phase !== "play") return;
  const j = room.j, seat = j.turn;
  const p = at(room, seat);
  if (!p || (!p.bot && !force)) return;

  if (j.phase === "choose") {
    const count = [0, 0, 0, 0];
    j.hands[seat].forEach((c) => { if (!Joker.isJoker(c)) count[Joker.suitOf(c)]++; });
    let best = 0;
    count.forEach((n, i) => { if (n > count[best]) best = i; });
    Joker.chooseTrump(j, seat, count[best] ? best : Joker.NOTRUMP);
    say(room, p.name + " — " + (j.trump === Joker.NOTRUMP ? "ბეზი" : Joker.SUITS[j.trump]));
  } else if (j.phase === "bid") {
    const n = Joker.aiBid(j, seat);
    Joker.bid(j, seat, n);
    say(room, p.name + ": " + n);
  } else if (j.phase === "play") {
    const m = Joker.aiPlay(j, seat);
    Joker.play(j, seat, m.card, m.opts);
  }
  jokerAdvance(room);
}
function jokerMaybeBot(room) {
  const p = at(room, room.j.turn);
  if (p && p.bot) later(() => jokerBotMove(room), 900);
}

function jokerAdvance(room) {
  refreshPause(room);
  clearJokerClock(room);
  if (room.paused) { pushState(room); return; }
  if (room.j.phase === "handOver") { jokerHandOver(room); return; }
  if (room.j.phase === "over") { jokerMatchOver(room); return; }
  armJokerClock(room);
  jokerMaybeBot(room);
  pushState(room);
}

/* The end of a hand: everyone sees what everyone said, took and scored, and a
   moment later the next one is dealt. */
function jokerHandOver(room) {
  clearJokerClock(room);
  const j = room.j;
  const h = j.history[j.history.length - 1];
  room.reveal = { bids: h.bids, took: h.took, points: h.points,
                  set: h.set, size: h.size, bonus: j.setBonus || null };
  room.phase = "roundEnd";
  say(room, "ხელი დასრულდა");
  pushState(room);
  later(function () {
    if (!rooms.has(room.id) || room.phase !== "roundEnd") return;
    if (room.paused) { room.pendingNextRound = true; return; }
    jokerNextHand(room);
  }, BURA_NEXT_ROUND);
}
function jokerNextHand(room) {
  Joker.nextHand(room.j);
  room.reveal = null;
  room.phase = room.j.phase === "over" ? "over" : "play";
  jokerAdvance(room);
}

function jokerMatchOver(room) {
  clearJokerClock(room);
  room.phase = "over";
  const j = room.j;
  room.players.forEach((p) => {
    const s = io.sockets.sockets.get(p.id);
    /* In pairs `winner` is a TEAM and not a seat, so both partners win it or
       neither does. Reading it as a seat would hand the match to one of them
       and take it off the other. */
    const won = room.teams ? Joker.teamOf(j, p.seat) === j.winner : p.seat === j.winner;
    awardMatch(room, p, won);
    if (s) s.emit("matchOver", {
      youWon: won, scores: j.scores, myTeam: Joker.teamOf(j, p.seat),
      teams: !!room.teams, teamScores: room.teams ? Joker.teamScores(j) : null,
      target: 0, size: room.size,
      progress: p.profile ? summarise(p.profile) : null,
      settled: p.lastSettle || null, rating: p.lastRating || null, earned: p.lastEarned || [],
    });
    p.lastEarned = [];
  });
  pushState(room);
}

/* What one player may see: their own hand, how many everybody else is holding,
   what has been bid and taken, and the record of the hands already played.
   Never a card in somebody else's hand. */
function jokerView(room, seat) {
  const j = room.j;
  const me = room.players.find(function (p) { return p.seat === seat; });
  const base = {
    game: "joker",
    roomId: room.id, code: room.code, size: room.size,
    phase: room.phase, seat, log: room.log,
    paused: !!room.paused,
    waitingFor: room.paused ? room.players.filter(function (p) { return p.online === false; })
                                          .map(function (p) { return p.name; }) : [],
    resumeIn: room.resumeBy ? Math.max(0, Math.round((room.resumeBy - Date.now()) / 1000)) : null,
    roster: roster(room, seat), stake: matchStake(room),
    myLook: lookOf(room, seat),
  };
  if (!j) return lobbyView(room, me, base);
  // everybody, clockwise from this player's own chair
  const REL = ["me", "left", "across", "right"];
  const table = [];
  for (let i = 0; i < room.size; i++) {
    const st = (seat + i) % room.size;
    const q = at(room, st) || {};
    table.push({ seat: st, rel: REL[i], name: q.name || "მოთამაშე", bot: !!q.bot,
                 verified: !!q.verified, cards: j.hands[st] ? j.hands[st].length : 0,
                 bid: j.bids[st], took: j.took[st], score: j.scores[st],
                 dealer: j.dealer === st });
  }
  const spec = Joker.spec(j);
  return Object.assign({}, base, {
    hand: j.hands[seat],
    table,
    handNo: j.hand + 1, handsInMatch: Joker.handsIn(j), set: spec.set, cards: spec.size,
    /* The screen has to know whether it is showing four players or two pairs
       before it draws a single score. */
    teams: !!room.teams, variant: room.variant,
    teamScores: room.teams ? Joker.teamScores(j) : null,
    myTeam: Joker.teamOf(j, seat),
    trump: j.trump, turned: j.turned,
    stage: j.phase,                       // choose | bid | play | handOver | over
    turn: j.turn, myTurn: j.turn === seat && room.phase === "play",
    bids: j.bids, took: j.took, scores: j.scores,
    forbidden: j.phase === "bid" ? Joker.forbiddenBid(j, seat) : null,
    trick: j.trick.map(function (p) { return { seat: p.seat, card: p.card, high: p.high }; }),
    ledSuit: j.ledSuit,
    lastTrick: j.lastTrick,
    legal: (j.phase === "play" && j.turn === seat) ? Joker.legalPlays(j, seat) : [],
    history: j.history, bonuses: j.bonuses,
    reveal: room.reveal || null,
    moveLeft: room.moveDeadline ? Math.max(0, Math.ceil((room.moveDeadline - Date.now()) / 1000)) : null,
    overtimeLeft: room.overtimeUntil ? Math.max(0, Math.ceil((room.overtimeUntil - Date.now()) / 1000)) : null,
    bankFull: Math.round(RESERVE_START / 1000),   // so a screen knows what full looks like
    moveTime: Math.round(moveTimeOf(room) / 1000),
  });
}

/* Which starter this table wants. Named once so the pairing wait below can
   be written for every game rather than for domino and nobody else. */
function starterFor(room) {
  return room.game === "bura" ? startBura
       : room.game === "joker" ? startJoker
       : room.game === "nardi" ? startNardi
       : room.game === "damka" ? startDamka
       : startMatch;
}

function maybeStart(room) {
  if (room.players.length < room.size) { clearAuto(room); return false; }
  const go = starterFor(room);
  /* A table with no partners to settle starts the moment it is full. One
     that HAS them does not: it waits while people choose, and only seats
     the undecided when the grace runs out. ბურა and ჯოკერი used to skip
     this entirely and start on the fourth arrival — so the partner you got
     was whoever happened to join in step with you. */
  if (!hasPairs(room)) { clearAuto(room); go(room); return true; }
  const c0 = room.players.filter((p) => p.team === 0).length;
  const c1 = room.players.filter((p) => p.team === 1).length;
  if (c0 === 2 && c1 === 2) { clearAuto(room); go(room); return true; }
  if (!room.autoTimer) {
    room.autoStartAt = Date.now() + PAIR_GRACE;
    room.autoTimer = later(() => {
      room.autoTimer = null;
      if (rooms.has(room.id) && room.phase === "wait" && room.players.length === room.size) go(room);
    }, PAIR_GRACE);
  }
  return false;
}

function startMatch(room) {
  // a fresh match to write down, and a full bank of thinking time to spend
  room.players.forEach((p) => { p.settled = false; p.reserve = RESERVE_START; });
  clearAuto(room);
  assignSeats(room);                 // partners opposite; fills in anyone unpaired
  room.g = Ozi.newGame(room.target, room.size);
  room.lastWinner = 0;
  startRound(room, true);
}
const nextSeat = (room, s) => (s + 1) % room.size;

function startRound(room, firstHand) {
  room.handReveal = null;
  const g = room.g;
  if (!firstHand) Ozi.dealOpeningHand(g);   // fresh tiles for the new hand
  g.passes = 0;
  if (firstHand) {
    let hd = Ozi.highestDouble(g.hands);
    if (!hd) {                               // safety net; newGame guarantees one
      let bp = 0, bt = g.hands[0][0];
      for (let p = 0; p < 2; p++) for (const t of g.hands[p])
        if (t[0] + t[1] > bt[0] + bt[1]) { bt = t; bp = p; }
      hd = { player: bp, tile: bt };
    }
    Ozi.applyMove(g, hd.player, hd.tile, "open");
    g.turn = nextSeat(room, hd.player);
    say(room, `${at(room, hd.player).name} გახსნა [${hd.tile[0]}–${hd.tile[1]}]`);
  } else {
    g.turn = room.lastWinner;
    say(room, `ახალი ხელი — იწყებს ${at(room, g.turn).name}`);
  }
  room.phase = "play";
  advance(room);
}

// Make sure the player to move actually can move; otherwise draw or pass.
function advance(room) {
  const g = room.g;
  refreshPause(room);
  clearClock(room);                               // the clock is re-armed below
  if (room.paused) { pushState(room); return; }   // somebody dropped — hold everything
  for (let guard = 0; guard < 20; guard++) {
    // arm the clock BEFORE pushing, or the state goes out with no deadline in it
    if (Ozi.hasMove(g, g.hands[g.turn])) { room.phase = "play"; botMaybe(room); pushState(room); return; }
    if (Ozi.canDraw(g)) { room.phase = "draw"; botMaybe(room); pushState(room); return; }  // player picks a slot
    // stuck and nothing to draw -> pass
    g.passes++;
    say(room, `${at(room, g.turn).name}: პასი`);
    if (g.passes >= room.size) { endRound(room, null); return; }   // everyone stuck = blocked
    g.turn = nextSeat(room, g.turn);
  }
  pushState(room);
}

/* ------------------------------------------------------------------ *
 * progress
 *
 * Only the server hands out experience, coins or streaks. The browser draws
 * the same picture from public/js/progress.js, but nothing it says is taken
 * as fact — otherwise a level is just a number a player can type.
 * ------------------------------------------------------------------ */
// The shape the screens read. Levels are worked out from total xp, never
// stored, so an old record can never disagree with the current curve.
function summarise(p) {
  const lv = Progress.levelFromXp(p.xp);
  return {
    name: p.name, coins: p.coins, gems: p.gems || 0, picture: p.picture || null,
    equipped: Progress.equipped(p),
    xp: p.xp, level: lv.level, into: lv.into, need: lv.need,
    stats: p.stats,
    daily: Progress.dailyState(p.daily),
    achievements: Progress.achievementProgress(p),
  };
}

/* Hand out anything just earned, and return what it was so the screen can
   celebrate. Awards can cascade — the coins and xp from one achievement can
   carry a player over a level, which earns another — so this keeps going until
   nothing new lands, with a stop in case a future goal ever feeds itself. */
function collect(pr) {
  const won = [];
  for (let pass = 0; pass < 5; pass++) {
    const fresh = Progress.newlyEarned(pr);
    if (!fresh.length) break;
    fresh.forEach((a) => {
      pr.achievements[a.id] = { at: Date.now() };
      pr.coins += a.coins;
      pr.xp += a.xp;
      won.push({ id: a.id, title: a.title, coins: a.coins, xp: a.xp });
    });
  }
  return won;
}

/* Anything that changes a profile goes through here: pay out achievements, and
   hand over the gems a new level is worth. Gems are the slow currency — two a
   level and a few from the harder goals — so they are minted in exactly one
   place, where the level change can actually be seen. */
function settle(pr, change) {
  const before = Progress.levelFromXp(pr.xp).level;
  if (change) change(pr);
  const earned = collect(pr);
  const after = Progress.levelFromXp(pr.xp).level;
  const levels = Math.max(0, after - before);
  if (levels) pr.gems = (pr.gems || 0) + levels * Progress.GEMS_PER_LEVEL;
  store.save(pr);
  return { earned, levels, level: after };
}

function touch(room, p, fn) {
  if (!p || !p.profile) return [];   // a bot, or a player with no id yet
  const r = settle(p.profile, fn);
  if (r.earned.length) p.lastEarned = (p.lastEarned || []).concat(r.earned);
  if (r.levels) p.lastLevels = (p.lastLevels || 0) + r.levels;
  return r.earned;
}

// Everyone at the table gets credit for the hand; the winning side gets more.
function awardHand(room, winnerSeat) {
  const g = room.g;
  const winTeam = winnerSeat == null ? null : Ozi.teamOf(g, winnerSeat);
  room.players.forEach((p) => {
    const team = Ozi.teamOf(g, p.seat);
    const won = winTeam != null && team === winTeam;
    const scored = g.scores[team] - (p.scoreAtHandStart || 0);
    touch(room, p, (pr) => {
      pr.stats.hands++;
      if (won) pr.stats.handWins++;
      pr.stats.points += Math.max(0, scored);
      pr.stats.bestHand = Math.max(pr.stats.bestHand, Math.max(0, scored));
      pr.xp += Progress.handXp(won, scored);
    });
    p.scoreAtHandStart = g.scores[team];
  });
}

// The stake per room, and the only place it is settled. It used to be done in
// the browser, where a player could simply hand themselves the winnings.
const STAKES = { 75: 50, 175: 100, 255: 250, 355: 500 };
const stakeFor = (target) => STAKES[target] || STAKES[175];

/* Everyone at the table, as the versus card needs them: who they are, which
   side they are on, and what this match is worth. It is the same shape for all
   five games so one screen can introduce any of them, and it is only ever
   right once seats have been dealt — before that there is no side to be on. */
function roster(room, seat) {
  return room.players.map((p) => ({
    seat: p.seat, team: p.team, name: p.name,
    bot: !!p.bot, verified: !!p.verified,
    pic: p.profile ? (p.profile.picture || null) : null,
    level: p.profile ? Progress.levelFromXp(p.profile.xp).level : null,
    me: p.seat === seat,
    /* The bank, in seconds. It rides along with the roster because the roster
       is the one list every game already sends on every push — a screen that
       wants to show a clock draining does not have to be taught a new field
       five times. */
    bank: liveReserve(room, p),
  }));
}
const matchStake = (room) => stakeFor(room.target) * (room.stakeMul || 1);

/* The look this player's ACCOUNT is wearing.

   Every screen keeps a copy on the device so a table is the right colour
   before the server has answered — but that copy is written by the LOBBY. On
   a phone where the lobby had not fetched the signed-in profile yet, a game
   opened in the default colours, or in the ones the guest on that device had
   bought, and stayed that way until the player went back to the front page.
   It rides with the roster line for the same reason the bank does: it is the
   one line every game already sends. */
function lookOf(room, seat) {
  const p = room.players.find((x) => x.seat === seat);
  return p && p.profile ? Progress.equipped(p.profile) : null;
}

/* ---------------- the rating ----------------

   One number, moved after every online match: up on a win, down by the SAME
   on a loss. Symmetric on purpose, and it is what makes this a rating rather
   than a tally — with losses costing nothing, volume beats quality and a
   player who wins twenty of forty outranks one who wins five of six.
   Symmetric means the board answers one question: are you better than even.

   Weighted by what the room is worth, because a win in the master room should
   not be worth the same as a win in a blitz. The weight cuts BOTH ways — a
   loss up there costs four times as much — which is the whole point of
   choosing a room.

   Floored at zero. A beginner should be unranked, not buried, and nobody
   should be able to dig a hole they cannot climb out of.

   Deliberately NOT scored: coins held (that is a rich list, and the daily
   bonus and the top-up are in it), whether the cube was doubled (that rewards
   gambling, and the cube already multiplies the stake), and how "good" the
   moves were (judging that needs an engine stronger than our bots, and
   measuring players against our own bot would rank whoever imitates it). */
const RATING_WIN = 10;
const ROOM_WEIGHT = { 50: 1, 100: 1.5, 250: 2.5, 500: 4 };
const weightOf = (stake) => ROOM_WEIGHT[stake] || 1.5;

/* Bumped by hand to wipe every board and every rating at once. There is no
   other way to clear them on a host whose database we cannot reach from here,
   and a season that can be reset on purpose is worth having anyway. */
const BOARD_EPOCH = 1;

/* ---------------- the table of honour ----------------

   Which week it is, as a number that sorts. Monday-based UTC, because a
   season boundary that moves with the reader is a season two people disagree
   about — and the only thing this number has to do is be the same for
   everybody and change once a week.

   A SEASON, and not all time, on purpose: with all-time wins the first player
   ever sits at the top and nobody who joins later can ever catch up. That
   kills a board within a month at this size. A week is short enough that the
   list is worth looking at again, and long enough to be worth winning. */
function seasonOf(when) {
  const d = new Date(when || Date.now());
  const day = (d.getUTCDay() + 6) % 7;                     // Monday = 0
  const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
  return Math.floor(monday / 86400000);                    // days since epoch
}

/* Roll the season over if the week has turned. The best week a player ever had
   is kept, because a board nobody is topping any more should still be able to
   say what they once did. */
function freshBoard(pr) {
  const now = seasonOf();
  if (!pr.board) pr.board = { week: now, wins: 0, played: 0, best: 0, epoch: BOARD_EPOCH };
  /* A wipe asked for by hand: everything the board is made of goes, the
     rating included, because a rating carried across a reset is not a reset. */
  if ((pr.board.epoch || 0) !== BOARD_EPOCH) {
    pr.board = { week: now, wins: 0, played: 0, best: 0, epoch: BOARD_EPOCH };
    pr.rating = 0;
    return pr.board;
  }
  if (pr.board.week !== now) {
    pr.board.best = Math.max(pr.board.best || 0, pr.board.wins || 0);
    pr.board.week = now;
    pr.board.wins = 0;
    pr.board.played = 0;
  }
  return pr.board;
}

function awardMatch(room, p, won) {
  /* Giving a chair up loses the match, which is what the screen warns
     before it asks. Without this the computer could go on and win with the
     cards of somebody who had already walked out, and the win would be
     written down as theirs. A player who leaves is booked there and then,
     so this also has to refuse to write the same match down twice. */
  if (p.gone) won = false;
  const drawn = won === null;     // dead level: nobody pays and nobody is paid
  won = !!won;
  if (p.settled) return;
  p.settled = true;
  touch(room, p, (pr) => {
    pr.stats.matches++;
    if (drawn) {
      // played and not won, and not lost either: nothing moves
    } else if (won) {
      pr.stats.matchWins++;
      pr.stats.streak++;
      pr.stats.bestStreak = Math.max(pr.stats.bestStreak, pr.stats.streak);
    } else {
      pr.stats.streak = 0;
    }
    pr.xp += Progress.matchXp(won);

    /* The board counts ONLINE matches only. A practice game against the
       computer already pays no coins, and it must not pay rank either — a
       leaderboard a player can farm against a bot is a list of who left their
       phone on longest. Every chair at an online table was
       taken by a person, whoever is sitting in it by the end: asking who is a
       computer NOW meant that beating somebody who walked out counted for
       nothing. */
    const real = room.players.some((o) => o !== p);
    if (real) {
      const b = freshBoard(pr);
      b.played++;
      /* The rating moves here and nowhere else, on the same line as the coins
         and by the same rule: what the room is worth decides how much. */
      const w = weightOf(stakeFor(room.target));
      const move = Math.round(RATING_WIN * w) * (drawn ? 0 : won ? 1 : -1);
      pr.rating = Math.max(0, Math.round((pr.rating || 0) + move));
      p.lastRating = { move, after: pr.rating };
      if (won) {
        b.wins++;
        // kept per game from the first day, so five boards later is a query
        pr.wins = pr.wins || {};
        pr.wins[room.game || "domino"] = (pr.wins[room.game || "domino"] || 0) + 1;
      }
    }

    /* The cube multiplies what the match is worth. It lives on the room, and
       it is applied here, where the only settling happens. */
    const stake = stakeFor(room.target) * (room.stakeMul || 1);
    const delta = drawn ? 0 : won ? stake : -stake;
    pr.coins = Math.max(0, pr.coins + delta);
    p.lastSettle = { stake, delta, after: pr.coins };
  });
}

function endRound(room, winnerSeat) {
  const g = room.g;
  clearClock(room);
  const wasBlocked = winnerSeat === null;     // decided before winnerSeat is reassigned
  const teamName = (t) => room.players.filter((p) => Ozi.teamOf(g, p.seat) === t)
    .map((p) => p.name).join(" + ");
  let text;
  if (winnerSeat === null) {
    // blocked: only the side with fewer pips scores (see Ozi.blockResult)
    const r = Ozi.blockResult(g);
    if (r.draw) { text = "ბლოკი — ფრე (თანაბარი ქულა)"; room.lastWinner = g.turn; }
    else {
      g.scores[r.team] += r.bonus;
      text = `ბლოკი! ${teamName(r.team)} — +${r.bonus} ქულა`;
      room.lastWinner = Ozi.seatsOfTeam(g, r.team)[0];
    }
  } else {
    const team = Ozi.teamOf(g, winnerSeat);
    const bonus = Ozi.teamHandPoints(g, 1 - team);
    g.scores[team] += bonus;
    text = `${at(room, winnerSeat).name} დაასრულა ხელი — +${bonus} ქულა`;
    room.lastWinner = winnerSeat;
  }

  /* What everyone was still holding, turned face up. The losing side is being
     charged for exactly these tiles, so both players get to count them rather
     than take the number on trust. */
  room.handReveal = {
    hands: room.players.map((p) => ({ seat: p.seat, name: p.name, tiles: g.hands[p.seat].slice() })),
    raw: room.players.map((p) => Ozi.rawPoints(g.hands[p.seat])),
  };
  g.round++;
  const mr = Ozi.matchResult(g, wasBlocked);   // handles the "რიბა" rule
  say(room, `${text} | ანგარიში ${g.scores[0]} : ${g.scores[1]}`
    + (mr.reason === "block" ? " — რიბა! დამატებითი ხელი"
     : mr.reason === "level" ? " — თანაბარია! დამატებითი ხელი" : ""));

  // credit the hand before anything else — a match that ends here still counts
  // the hand that ended it
  awardHand(room, wasBlocked ? null : room.lastWinner);

  if (mr.over) {
    room.phase = "over";
    const champTeam = mr.champTeam;
    room.players.forEach((p) => {
      const s = io.sockets.sockets.get(p.id);
      const won = Ozi.teamOf(g, p.seat) === champTeam;
      awardMatch(room, p, won);
      if (s) s.emit("matchOver", {
        youWon: won,
        scores: g.scores, myTeam: Ozi.teamOf(g, p.seat), target: g.target, size: room.size,
        progress: p.profile ? summarise(p.profile) : null,
        settled: p.lastSettle || null, rating: p.lastRating || null,
        earned: p.lastEarned || [] });
      p.lastEarned = [];
    });
    pushState(room);
  } else {
    room.phase = "roundEnd";
    pushState(room);
    later(() => {
      if (!rooms.has(room.id) || room.phase !== "roundEnd") return;
      if (room.paused) { room.pendingNextRound = true; return; }  // wait for the drop
      startRound(room, false);
      // long enough to add up seven tiles without hurrying — the hands are
      // face up during this pause, and the score is made of them
    }, 5000);
  }
}

/* ------------------------------------------------------------------ *
 * sockets
 * ------------------------------------------------------------------ */
io.on("connection", (socket) => {
  /* Anyone on the internet can send us anything at all, including nothing.
     A missing payload used to throw straight out of the handler while
     destructuring, and an uncaught throw here takes the whole process down —
     with every live game on it. So no handler is registered directly: they all
     go through here, which guarantees an object and swallows the fall. */
  const on = (event, fn) => socket.on(event, (payload) => {
    const oops = (err) => console.error(`[${event}] ignored:`, (err && err.message) || err);
    try {
      const r = fn(payload && typeof payload === "object" ? payload : {});
      if (r && typeof r.then === "function") r.catch(oops);   // handlers may be async
    } catch (err) { oops(err); }
  });

  // A name is typed by a stranger and shown to everyone else: keep it short,
  // one line, and free of the characters that turn text into markup.
  const clean = (n) => String(n == null ? "" : n)
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")   // control chars and tag brackets
    .trim().slice(0, 14).trim() || "სტუმარი";

  // Work out who this is before seating them. A Google token is checked with
  // Google; anything else is a guest, taken at their word — which is exactly
  // why only a signed-in name is ever marked verified.
  async function identify(auth, name) {
    let stale = false;
    if (auth && auth.kind === "google" && auth.idToken) {
      const ok = await verifyGoogle(auth.idToken);
      if (ok) return { name: ok.name || name, account: ok.account, picture: ok.picture, verified: true };
      /* The token did not check out — usually just old, since Google's last
         about an hour. For SITTING DOWN that is not a reason to turn anybody
         away: they keep playing under the device's own progress rather than
         being left with nothing, and the name loses its tick.

         For READING A PROFILE it is a different matter, and `stale` is how
         the two are told apart. Handing back the guest's coins to somebody
         who asked as themselves is not a fallback, it is a wrong answer — and
         a silent one, which is why it looked intermittent: whenever Google's
         certificates had to be fetched and the fetch was slow or refused, a
         signed-in player was quietly shown the progress of the guest they
         used to be. */
      stale = true;
    }
    // A guest still gets progress, kept against the id their device made. It
    // stays with the device rather than the person — signing in is what
    // carries a level to a new phone.
    const id = auth && typeof auth.id === "string" && auth.id.length <= 64 ? auth.id : null;
    return { name, account: id ? "guest:" + id : null, verified: false, stale };
  }

  // identify(), then fetch what we already know about them
  async function whoIs(auth, name) {
    const who = await identify(auth, name);
    if (!who.account) return who;
    who.profile = await store.load(who.account, who.verified ? "google" : "guest", who.name);
    // Keep the picture with the account rather than only on the phone that
    // signed in, so it is there on the next device too. Google changes the
    // address when the photo changes, so the newest one always wins.
    if (who.picture && who.profile.picture !== who.picture) {
      who.profile.picture = who.picture;
      store.save(who.profile);
    }
    return who;
  }

  function seat(room, who, token) {
    let nm = clean(who && who.name);
    // two players may pick the same name — keep them tellable apart
    if (room.players.some((p) => p.name === nm)) nm = nm + " (2)";
    // the lowest free number: somebody may have left the middle of the row
    let idx = 0;
    while (room.players.some((p) => p.idx === idx)) idx++;
    // team stays null until the player picks a partner (or the table fills up);
    // token is how we recognise them if their connection drops
    room.players.push({ id: socket.id, name: nm, idx, seat: idx, team: null,
      account: (who && who.account) || null, verified: !!(who && who.verified),
      profile: (who && who.profile) || null,
      token: token || ("t" + Math.random().toString(36).slice(2)), online: true });
    socket.data.roomId = room.id;
    socket.join(room.id);
    return idx;
  }

  /* Which table is being asked for. ბურა counts to 6, 11 or 21 and comes in two
     variants; domino counts to one of its four targets. Anything unrecognised
     falls back rather than being refused, so an older client still gets a game. */
  const tableWanted = (p) => {
    const game = ["bura", "joker", "nardi", "damka"].includes(p.game) ? p.game : "domino";
    // ჯოკერი is four players and twenty-four hands, always; pairs at ბურა are
    // ხუთკარტა only, because the short deck cannot feed four hands
    const size = game === "joker" ? 4
      : (game === "nardi" || game === "damka") ? 2         // both are one against one
      : (p.size === 4 ? 4 : 2);
    const variant = game === "nardi" ? (p.variant === "short" ? "short" : "long")
      : game === "damka" ? ""
      : game === "joker" ? (p.variant === "nines" ? "nines" : "full")
      : (game === "bura" && size === 4) ? "5" : (p.variant === "3" ? "3" : "5");
    const teams = game === "joker" ? !!p.teams : false;
    const target = game === "joker" ? 0
      : game === "damka" ? 0
      : game === "nardi" ? ([1, 3, 5, 7].includes(p.target) ? p.target : 3)
      : game === "bura" ? ([6, 11, 21].includes(p.target) ? p.target : 11)
      : (TARGETS.includes(p.target) ? p.target : 175);
    // the agreement is part of the table: a quick match must not seat two
    // players who disagree about it together
    const openMalutka = p.openMalutka !== false;
    return { game, variant, size, target, openMalutka, teams };
  };

  // --- quick match: pair with anyone waiting on the same target AND table size ---
  /* A player already sitting at a live match must not be dealt into another
     one. A second tap, a screen that retries, a stray event — any of them used
     to pull them out of the game they were playing and leave the table they
     came from hanging, its other players pushing state at a socket that had
     gone somewhere else. Nothing on the way out of a match is refused: the
     screen sends leaveRoom when the player means it, and a finished or
     still-waiting table is simply left behind. */
  /* A chair a player is still holding, whether or not this socket is the one
     sitting in it. After a drop they come back on a new socket, and the chair
     is theirs by token — which is the whole point of holding it. */
  function heldRoom(sock, token) {
    const held = chairOf(token);
    return (held && held.room) || roomOf(sock) || null;
  }

  /* Nobody sits at two tables. A live one holds them until they say they mean
     to leave it, so the table is named back to them and the join is refused;
     the screen offers the way back. One that is finished or still filling is
     nothing to hold anybody, so it is left properly and the join goes ahead. */
  function busyElsewhere(sock, token) {
    const room = heldRoom(sock, token);
    if (!room) return false;
    const live = room.phase === "play" || room.phase === "draw" || room.phase === "roundEnd";
    const p = room.players.find((x) => x.id === sock.id || (token && x.token === token));
    if (live) {
      if (p) sock.emit("atTable", {
        game: room.game, size: room.size, code: room.code,
        variant: room.variant, phase: room.phase, seat: p.seat, playing: true,
      });
      return true;
    }
    if (p && p.id !== sock.id) { p.id = sock.id; sock.data.roomId = room.id; }
    leave(sock, true);            // finished or still waiting: leave it properly
    return false;
  }

  /* Sitting down waits on Google and on the store, and two taps used to pass
     the check above together and take two chairs. One at a time per screen —
     and a screen that has gone while we were asking is not seated at all. */
  const sitting = (fn) => async (payload) => {
    if (socket.data.joining) return;
    socket.data.joining = true;
    try { await fn(payload); } finally { socket.data.joining = false; }
  };
  const stillHere = (token) => socket.connected && !busyElsewhere(socket, token);

  on("quickJoin", sitting(async (payload) => {
    if (busyElsewhere(socket, payload && payload.token)) return;
    const { name, token, auth } = payload;
    const { game, variant, size: sz, target: t, openMalutka, teams } = tableWanted(payload);
    const who = await whoIs(auth, name);
    if (!stillHere(token)) return;
    /* Any table of this shape that is still short of a player — the fullest
       first. Asked of the tables themselves rather than of a list kept beside
       them: the list forgot a table the moment anybody left it, and the three
       who had stayed were never joined by a fourth. */
    const key = waitKey(t, sz, game, variant, openMalutka, teams);
    let room = [...rooms.values()]
      .filter((x) => x.quick === key && x.phase === "wait" && x.players.length < x.size)
      .sort((a, b) => b.players.length - a.players.length)[0];
    if (room) {
      seat(room, who, token);
      say(room, room.players.length >= room.size
        ? (sz === 4 ? "მაგიდა შედგა — აირჩიეთ წყვილები" : "მოწინააღმდეგე მოიძებნა!")
        : `ველოდებით — ${room.players.length}/${room.size}`);
      if (!maybeStart(room)) pushState(room);
    } else {
      room = createRoom(t, false, sz, { game, variant, openMalutka, teams });
      seat(room, who, token);
      room.quick = key;
      say(room, `ველოდებით — 1/${sz}`);
      pushState(room);
    }
  }));

  // --- private table: create / join by code ---
  on("createTable", sitting(async (payload) => {
    if (busyElsewhere(socket, payload && payload.token)) return;
    const { name, token, auth } = payload;
    const { game, variant, size: sz, target: t, openMalutka, teams } = tableWanted(payload);
    const who = await whoIs(auth, name);
    if (!stillHere(token)) return;
    const room = createRoom(t, true, sz, { game, variant, openMalutka, teams });
    seat(room, who, token);
    say(room, "გაუზიარე კოდი მეგობრებს");
    pushState(room);
  }));

  /* ---------------------------------------------------------------- *
   * A code names a TABLE, and a table is one game
   *
   * The code is four letters and says nothing about which game it is for, so
   * the lobby used to guess — from which friend window the code was typed
   * into. დამკა has no card of its own; it lives in the ნარდი room, so its
   * friend window is ნარდი's, and a friend typing a დამკა code was sent to
   * the ნარდი screen. The server seated them anyway. They sat at a table
   * their screen could not draw, the host waited for somebody who never
   * appeared, and the guest was left looking at a ნარდი board.
   *
   * So the table says what it is. `peekTable` answers before anybody moves,
   * and `joinTable` refuses a screen that is for a different game — telling
   * it where to go instead of sitting it down in the wrong room. Nothing is
   * given away that the code did not already open: the game and its shape,
   * never who is sitting there.
   * ---------------------------------------------------------------- */
  const tableInfo = (room) => ({
    code: room.code, game: room.game, variant: room.variant,
    size: room.size, teams: !!room.teams, target: room.target,
  });
  const findTable = (code) =>
    [...rooms.values()].find((r) => r.code && r.code === String(code || "").toUpperCase());

  on("peekTable", ({ code } = {}) => {
    const room = findTable(code);
    socket.emit("tableInfo", room ? tableInfo(room)
                                  : { code: String(code || "").toUpperCase(), missing: true });
  });

  on("joinTable", sitting(async ({ code, name, token, auth, game, variant, size, teams }) => {
    if (busyElsewhere(socket, token)) return;
    const room = findTable(code);
    if (!room) return socket.emit("joinError", "ასეთი მაგიდა ვერ მოიძებნა");
    /* Only what the screen actually said is compared. An older app sends no
       game at all, and is seated exactly as it always was. */
    const wrong = (game != null && game !== room.game)
      || (variant != null && room.variant && String(variant) !== String(room.variant))
      || (size != null && +size !== room.size)
      || (teams != null && room.game === "joker" && !!teams !== !!room.teams);
    if (wrong) return socket.emit("wrongTable", tableInfo(room));
    if (room.players.length >= room.size) return socket.emit("joinError", "მაგიდა უკვე სავსეა");
    const who = await whoIs(auth, name);
    if (!stillHere(token)) return;
    if (!rooms.has(room.id)) return socket.emit("joinError", "ასეთი მაგიდა ვერ მოიძებნა");
    if (room.players.length >= room.size) return socket.emit("joinError", "მაგიდა უკვე სავსეა");
    seat(room, who, token);
    say(room, room.players.length >= room.size
      ? (room.size === 4 ? "მაგიდა შედგა — აირჩიეთ წყვილები" : "მეგობარი შემოვიდა!")
      : `ველოდებით — ${room.players.length}/${room.size}`);
    if (!maybeStart(room)) pushState(room);
  }));

  // --- 2v2 waiting room: pick who you play with ---
  on("choosePartner", ({ idx }) => {
    const room = roomOf(socket); if (!room || room.phase !== "wait" || room.size !== 4) return;
    const me = room.players.find((p) => p.id === socket.id);
    const other = room.players.find((p) => p.idx === idx);
    if (!me || !other || other.idx === me.idx) return;
    const count = (t) => room.players.filter((p) => p.team === t && p.idx !== me.idx).length;

    if (other.team === 0 || other.team === 1) {
      if (count(other.team) >= 2) return socket.emit("joinError", "ეს წყვილი უკვე შედგა");
      me.team = other.team;
    } else {
      const free = count(0) === 0 ? 0 : count(1) === 0 ? 1 : null;   // need a whole empty team
      if (free === null) return socket.emit("joinError", "ადგილი აღარ არის");
      me.team = free; other.team = free;
    }
    say(room, `${me.name} + ${other.name} — წყვილი`);
    if (!maybeStart(room)) pushState(room);
  });

  on("stayAlone", () => {
    const room = roomOf(socket); if (!room || room.phase !== "wait" || room.size !== 4) return;
    const me = room.players.find((p) => p.id === socket.id);
    if (!me) return;
    me.team = null;
    say(room, `${me.name} ელოდება თავის წყვილს`);
    pushState(room);
  });

  // --- moves ---
  on("play", ({ tile, side }) => {
    const room = roomOf(socket); if (!room || room.phase !== "play" || room.paused) return;
    const s = seatOf(room, socket); const g = room.g;
    if (s < 0 || g.turn !== s) return;
    if (!Array.isArray(tile) || tile.length !== 2) return;
    if (!g.hands[s].some((t) => Ozi.sameTile(t, tile))) return;          // not your tile
    if (!Ozi.matchingSides(g, tile).includes(side)) return;              // illegal side

    spendOvertime(room);          // pay for the thinking time actually used
    const pts = Ozi.applyMove(g, s, tile, side);
    g.passes = 0;
    say(room, `${at(room, s).name}: [${tile[0]}–${tile[1]}]` + (pts ? ` — +${pts} ქულა!` : ""));
    if (g.hands[s].length === 0) return endRound(room, s);
    g.turn = nextSeat(room, s);
    advance(room);
  });

  on("draw", ({ slot }) => {
    const room = roomOf(socket); if (!room || room.phase !== "draw" || room.paused) return;
    const s = seatOf(room, socket); const g = room.g;
    if (s < 0 || g.turn !== s) return;
    const t = Ozi.drawSlot(g, s, slot);
    if (!t) return;
    acted(room);
    say(room, `${at(room, s).name} აიღო ბაზრიდან`);
    advance(room);   // may need to draw again, or can now play
  });

  /* ---------------- ნარდი and დამკა: the moves ----------------
     The engine checks every one of these before anything changes, so a client
     cannot roll twice, move a checker it does not own, play a die it was not
     given, or move at all when it is not its turn. The dice are thrown HERE:
     a client that threw its own could throw again until it liked the answer. */
  const boardRoom = (game, held) => {
    const room = roomOf(socket);
    return room && room.game === game && room[held] && !room.paused ? room : null;
  };
  const mySeat = (room) => {
    const p = room.players.find((x) => x.id === socket.id);
    return p ? p.seat : -1;
  };

  /* The opening die. Not a turn — both players throw one at the same time and
     the higher opens — so this is the one throw that is not checked against
     whose side it is. The engine refuses a second die from the same seat, and
     wipes both on a tie so they can throw again. */
  on("nOpen", () => {
    const room = boardRoom("nardi", "n");
    if (!room || room.phase !== "play" || room.paused) return;
    const n = room.n;
    if (n.phase !== "opening") return;
    const seat = mySeat(room);
    if (seat !== 0 && seat !== 1) return;
    if (Nardi.openRoll(n, seat) == null) return;   // already thrown
    nardiAdvance(room);
  });

  on("nRoll", () => {
    const room = boardRoom("nardi", "n");
    if (!room || room.phase !== "play" || room.offer) return;
    const n = room.n;
    if (n.side !== mySeat(room) || n.phase !== "roll") return;
    acted(room);
    room.offerLapsed = false;
    Nardi.roll(n);
    nardiAdvance(room);
  });

  /* A move is provisional until the player says the turn is over. The server
     keeps the board as it was before each one, so `nUndo` is a restore rather
     than an inverse — there is no arithmetic to get wrong, and a hit checker
     comes back off the bar by itself. */
  on("nMove", (msg) => {
    const room = boardRoom("nardi", "n");
    if (!room || room.phase !== "play") return;
    const n = room.n;
    if (n.side !== mySeat(room) || n.phase !== "move") return;
    const from = msg && msg.from, die = msg && msg.die;
    if (!Number.isInteger(from) || !Number.isInteger(die)) return;
    const was = n.side;
    const before = JSON.stringify(n);
    const forced = Nardi.isForced(n, from, die);
    if (!Nardi.move(n, from, die, true)) return;
    if (!room.nHist) room.nHist = [];
    room.nHist.push({ was: before, forced });
    /* Dice still in hand that the board will not take are thrown away here,
       not left for the player to dismiss. A die you spent is a decision and
       the turn waits for you; a die you could never play is not. */
    if (Nardi.stuck(n)) { nardiStuck(room, true); return; }
    /* Still the same turn: send the board and leave the clock exactly where it
       is. It was started again here, and a move put down and taken back bought
       a fresh forty seconds for as long as anybody cared to go on doing it. */
    if (n.phase === "move" && n.side === was) { pushState(room); return; }
    acted(room);
    nardiAdvance(room);
  });

  /* ---------------- the cube ----------------
     Offered before you roll and never in the middle of a turn: doubling after
     seeing the dice would not be a stake, it would be a refund. The other
     player takes it or gives up the match at the price it stands at now. */
  on("nDouble", () => {
    const room = boardRoom("nardi", "n");
    if (!room || room.phase !== "play" || room.paused || room.offer || room.offerLapsed) return;
    const n = room.n, seat = mySeat(room);
    if (n.side !== seat || n.phase !== "roll") return;
    if ((room.stakeMul || 1) >= 8) return;
    if (room.cubeOwner !== null && room.cubeOwner !== seat) return;
    if (room.players.length < 2 || room.players.some((p) => p.bot)) return;
    acted(room);
    room.offer = { by: seat, to: 1 - seat };
    clearBoardClock(room);
    /* An unanswered question must not lock the table. It simply lapses, and
       the player who offered rolls as if they never had — nobody can be hurt
       by a dropped connection that way. */
    clearTimeout(room.offerTimer);
    room.offerTimer = later(() => {
      if (!rooms.has(room.id) || !room.offer || room.phase !== "play") return;
      room.offer = null;
      room.offerLapsed = true;        // once a turn: asking again is only stalling
      nardiAdvance(room);
    }, 30000);
    pushState(room);
  });

  on("nDoubleAnswer", (msg) => {
    const room = boardRoom("nardi", "n");
    if (!room || room.phase !== "play" || !room.offer) return;
    const seat = mySeat(room);
    if (room.offer.to !== seat) return;            // not your question to answer
    clearTimeout(room.offerTimer); room.offerTimer = null;
    const take = !!(msg && msg.take);
    room.offer = null;
    if (!take) { resignMatch(room, seat); return; }
    room.stakeMul = (room.stakeMul || 1) * 2;
    room.cubeOwner = seat;                          // now it is his to offer next
    say(room, "ფსონი ×" + room.stakeMul);
    nardiAdvance(room);
  });

  on("nUndo", () => {
    const room = boardRoom("nardi", "n");
    if (!room || room.phase !== "play" || room.paused) return;
    const n = room.n;
    if (n.side !== mySeat(room) || n.phase !== "move") return;
    if (!nardiUndos(room)) return;
    /* Back to the last DECISION: what played itself after it goes too, or it
       would only be put back to play itself again. */
    let h;
    do h = room.nHist.pop(); while (h.forced);
    room.n = JSON.parse(h.was);
    // the clock is only stopped if the board had just run out of moves
    if (!room.moveTimer) armBoardClock(room, room.n.side, room.clockLeft);
    pushState(room);
  });

  on("nDone", () => {
    const room = boardRoom("nardi", "n");
    if (!room || room.phase !== "play" || room.paused) return;
    const n = room.n;
    if (n.side !== mySeat(room) || !Nardi.turnOver(n)) return;
    acted(room);
    Nardi.endTurn(n);
    nardiAdvance(room);
  });

  on("dMove", (msg) => {
    const room = boardRoom("damka", "d");
    if (!room || room.phase !== "play") return;
    const d = room.d;
    if (d.side !== mySeat(room) || d.phase !== "move") return;
    const from = msg && msg.from, to = msg && msg.to;
    if (!Number.isInteger(from) || !Number.isInteger(to)) return;
    const was = d.side;
    if (!Damka.move(d, from, to)) return;
    acted(room);
    /* A jump that can go on has not ended the turn, and the engine says so by
       not handing it over. The clock stays with the same player. */
    if (d.phase === "move" && d.side === was) { armBoardClock(room, was); pushState(room); return; }
    damkaAdvance(room);
  });

  /* ---------------- ბურა: the moves ----------------
     Every one of these is checked by the engine before anything changes, so a
     client cannot lead out of turn, answer with the wrong number of cards, or
     play a card it does not hold. */
  const buraRoom = () => {
    const room = roomOf(socket);
    return room && room.game === "bura" && room.b && !room.paused ? room : null;
  };

  /* Putting cards down, whichever way it was asked for. There used to be two
     doors into this and one of them — the ბურა button, which has its own
     event — walked past clearing the table, so the trick before it stayed in
     front of a player who had not played a card. One door now. */
  function buraPutDown(room, seat, cards, unturned, said) {
    const ok = unturned ? Bura.malutka(room.b, seat) : Bura.lead(room.b, seat, cards);
    if (!ok) return false;
    acted(room);
    startBuraTrick(room, room.b.lead.cards.slice(), room.b.lead.seat);
    say(room, said);
    buraAdvance(room);
    return true;
  }

  /* A card is two whole numbers. Anything else that merely LOOKS equal to one
     used to be found in the hand, taken out of it, and lost. */
  const cardsFrom = (list) => {
    if (!Array.isArray(list) || list.length > 5) return null;
    const ok = list.every((c) => Array.isArray(c) && c.length === 2 && c.every(Number.isInteger));
    return ok ? list.map((c) => [c[0], c[1]]) : null;
  };

  on("bLead", ({ cards: sent, unturned }) => {
    const room = buraRoom(); if (!room || room.phase !== "play") return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    const cards = cardsFrom(sent);
    if (!cards || !cards.length) return;
    // a malutka may land on an empty table or straight back on a lead
    buraPutDown(room, seat, cards, unturned,
      at(room, seat).name + (unturned ? " — მალუტკა!" : " ჩამოვიდა " + cards.length + " კარტით"));
  });

  on("bAnswer", ({ cards: sent }) => {
    const room = buraRoom(); if (!room || room.phase !== "play" || !room.b.lead) return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    const cards = cardsFrom(sent);
    if (!cards) return;
    const already = Bura.committed(room.b, seat);
    const took = Bura.answer(room.b, seat, cards);
    if (took == null) return;
    acted(room);
    recordBuraAnswer(room, seat, already.concat(cards), already.length, took);
    if (took !== -1)
      say(room, took === seat ? at(room, seat).name + " გაჭრა" : at(room, seat).name + " ვერ გაჭრა");
    buraAdvance(room);
  });

  on("bCall", () => {
    const room = buraRoom(); if (!room || room.phase !== "play") return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    if (!Bura.call(room.b, seat)) return;
    acted(room);
    say(room, at(room, seat).name + ": " + Bura.CALLS[room.b.bid.pending.level - 1]);
    buraAdvance(room);              // the clock is now on whoever has to answer
  });

  on("bAccept", () => {
    const room = buraRoom(); if (!room || room.phase !== "play") return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    if (!Bura.acceptCall(room.b, seat)) return;
    acted(room);
    say(room, at(room, seat).name + " მიიღო");
    buraAdvance(room);
  });

  on("bConcede", () => {
    const room = buraRoom(); if (!room || room.phase !== "play") return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    if (!Bura.concede(room.b, seat)) return;
    acted(room);
    say(room, at(room, seat).name + " დათმო");
    buraRoundOver(room);
  });

  /* ბურა is played rather than announced: it goes down like a malutka and
     wins the round only by taking the trick, which the engine settles. */
  // the same move as a malutka, announced differently — one code path
  on("bBura", () => {
    const room = buraRoom(); if (!room || room.phase !== "play") return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    buraPutDown(room, seat, null, true, at(room, seat).name + ": ბურა!");
  });


  /* ---------------- ჯოკერი ----------------
     Three things a player can do: name the trump when it falls to them, say
     what they will take, and put a card down. Everything is checked by the
     engine, so nothing here can be talked into an illegal move. */
  const jokerRoom = () => {
    const room = roomOf(socket);
    return room && room.game === "joker" && room.j && !room.paused ? room : null;
  };

  on("jChoose", ({ trump }) => {
    const room = jokerRoom(); if (!room || room.phase !== "play") return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    const t = trump === "bez" ? Joker.NOTRUMP : trump;
    if (!Joker.chooseTrump(room.j, seat, t)) return;
    acted(room);
    say(room, at(room, seat).name + " — "
      + (room.j.trump === Joker.NOTRUMP ? "ბეზი" : Joker.SUITS[room.j.trump]));
    jokerAdvance(room);
  });

  on("jBid", ({ n }) => {
    const room = jokerRoom(); if (!room || room.phase !== "play") return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    if (!Joker.bid(room.j, seat, n)) return;
    acted(room);
    say(room, at(room, seat).name + ": " + n);
    jokerAdvance(room);
  });

  on("jPlay", ({ card, high, suit }) => {
    const room = jokerRoom(); if (!room || room.phase !== "play") return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    if (!Array.isArray(card) || card.length !== 2 || !card.every(Number.isInteger)) return;
    if (!Joker.play(room.j, seat, card, { high, suit })) return;
    acted(room);
    jokerAdvance(room);
  });

  on("bVar", () => {
    const room = buraRoom(); if (!room || room.phase !== "play") return;
    const seat = seatOf(room, socket); if (seat < 0) return;
    const r = Bura.sayVar(room.b, seat);
    if (!r) return;
    acted(room);
    say(room, at(room, seat).name + (r.right ? ": ვარ — სწორი!" : ": ვარ — არასწორი"));
    buraRoundOver(room);
  });

  /* ---------------- profile: level, coins, streaks ---------------- */
  on("profile", async ({ auth, name }) => {
    const who = await whoIs(auth, clean(name));
    /* Asked as themselves and could not be checked: say nothing rather than
       something wrong. The browser knows what to do with a null — it renews
       the token once and asks again — and that is a great deal better than
       showing a signed-in player the coins of the guest they used to be. */
    if (who.stale) return socket.emit("profile", null);
    if (!who.profile) return socket.emit("profile", null);
    if (who.name && who.profile.name !== who.name) {
      who.profile.name = clean(who.name);
      store.save(who.profile);
    }
    socket.emit("profile", { ...summarise(who.profile), verified: who.verified });
  });

  // The daily reward is worked out and granted here, never asked for. A second
  // request on the same day simply gets the same "already claimed" answer.
  on("claimDaily", async ({ auth, name }) => {
    const who = await whoIs(auth, clean(name));
    if (!who.profile) return socket.emit("dailyResult", { ok: false, reason: "unknown" });
    const pr = who.profile;
    const state = Progress.dailyState(pr.daily);
    if (!state.canClaim) return socket.emit("dailyResult", { ok: false, reason: "claimed", ...summarise(pr) });

    const r = settle(pr, () => {
      pr.coins += state.reward;
      pr.xp += Progress.XP.dailyClaim;
      pr.daily = { lastClaim: Date.now(), streak: state.streak };
    });
    socket.emit("dailyResult", { ok: true, reward: state.reward, streak: state.streak, day: state.day,
      earned: r.earned, levels: r.levels, ...summarise(pr) });
  });

  /* ---------------- the shop ----------------
     Buying happens here and nowhere else. The browser knows the prices only so
     it can draw them; if it were trusted to say what was paid, everything would
     be free to anyone willing to edit a number. */
  on("shop", async ({ auth, name }) => {
    const who = await whoIs(auth, clean(name));
    // the same rule as the profile: the wrong shelf is worse than no shelf
    if (who.stale || !who.profile) return socket.emit("shop", null);
    socket.emit("shop", { items: Progress.shopState(who.profile), ...summarise(who.profile) });
  });

  on("buy", async ({ auth, name, id }) => {
    const who = await whoIs(auth, clean(name));
    const pr = who.profile;
    const item = Progress.shopById[id];
    const fail = (why) => socket.emit("buyResult", { ok: false, why, ...(pr ? summarise(pr) : {}) });
    if (!pr) return fail("unknown");
    if (!item) return fail("no-such-item");
    if (Progress.owns(pr, id)) return fail("owned");

    const purse = item.currency === "gems" ? (pr.gems || 0) : pr.coins;
    if (purse < item.price) return fail("poor");

    if (item.currency === "gems") pr.gems = (pr.gems || 0) - item.price;
    else pr.coins -= item.price;
    pr.owned[id] = { at: Date.now() };
    pr.equipped[item.kind] = id;          // wear it straight away, it is why they bought it
    await store.save(pr);
    socket.emit("buyResult", { ok: true, id, items: Progress.shopState(pr), ...summarise(pr) });
  });

  on("equip", async ({ auth, name, id }) => {
    const who = await whoIs(auth, clean(name));
    const pr = who.profile;
    const item = Progress.shopById[id];
    if (!pr || !item || !Progress.owns(pr, id)) return socket.emit("buyResult", { ok: false, why: "not-owned" });
    pr.equipped[item.kind] = id;
    await store.save(pr);
    socket.emit("buyResult", { ok: true, id, items: Progress.shopState(pr), ...summarise(pr) });
  });

  on("redeem", async ({ auth, name, code }) => {
    const said = String(code || "").trim().toUpperCase();
    const who = await whoIs(auth, clean(name));
    const pr = who.profile;
    const no = (why) => socket.emit("redeemResult", { ok: false, why });
    if (!GRANT_CODE) return no("none");
    if (!pr) return no("unknown");
    if (!said || said !== GRANT_CODE) return no("wrong");
    pr.redeemed = pr.redeemed || {};
    if (pr.redeemed[said]) return no("used");

    pr.redeemed[said] = Date.now();
    const r = settle(pr, () => {
      pr.coins += GRANT_COINS;
      pr.gems = (pr.gems || 0) + GRANT_GEMS;
    });
    socket.emit("redeemResult", { ok: true, coinsAdded: GRANT_COINS, gemsAdded: GRANT_GEMS,
      earned: r.earned, ...summarise(pr) });
  });

  /* A player who has lost everything cannot sit at any table, so the game is
     over for them until something refills it. Handing it out only when they are
     actually short, and not again for an hour, keeps that from becoming an
     income: playing is still the way to get coins. */
  const RESCUE_TO = 500;
  const RESCUE_WAIT = 60 * 60 * 1000;

  on("topup", async ({ auth, name }) => {
    const who = await whoIs(auth, clean(name));
    const pr = who.profile;
    if (!pr) return socket.emit("topupResult", { ok: false, why: "unknown" });
    if (pr.coins >= stakeFor(75)) return socket.emit("topupResult", { ok: false, why: "not-broke", ...summarise(pr) });
    const since = Date.now() - (pr.lastTopup || 0);
    if (since < RESCUE_WAIT)
      return socket.emit("topupResult", { ok: false, why: "wait",
        minutes: Math.ceil((RESCUE_WAIT - since) / 60000), ...summarise(pr) });

    const added = Math.max(0, RESCUE_TO - pr.coins);
    pr.lastTopup = Date.now();
    const r = settle(pr, () => { pr.coins += added; });
    socket.emit("topupResult", { ok: true, added, earned: r.earned, ...summarise(pr) });
  });

  /* ---------------- the table of honour ----------------

     Read straight out of the store rather than kept in memory: the board has
     to include everybody, and memory only holds whoever is playing at this
     second. Sent with the asker's own row worked out separately, because the
     answer somebody actually wants from a leaderboard is where THEY are, and
     that is usually not in the top twenty. */
  on("board", async ({ auth, name }) => {
    const top = await store.top(20);
    const who = await whoIs(auth, clean(name));
    const pr = who.stale ? null : who.profile;
    let me = null;
    if (pr) {
      const b = freshBoard(pr);
      /* The rank is counted rather than looked up in the top twenty: a player
         in 340th place still gets to see 340. */
      const all = await store.top(5000);
      const at = all.findIndex((x) => x.id === pr.id);
      me = { name: pr.name || "", rating: Math.round(pr.rating || 0),
             wins: b.wins || 0, played: b.played || 0,
             best: b.best || 0, rank: at < 0 ? null : at + 1, of: all.length };
    }
    // an id is what a guest signs in WITH — it never leaves the server
    socket.emit("board", { season: seasonOf(), top: top.map(({ id, ...row }) => row), me });
  });

  on("leaveRoom", () => leave(socket, true));   // deliberate exit

  /* ---------------------------------------------------------------- *
   * A word across the table
   *
   * Four people who cannot say anything to each other are four people
   * playing four solitaire games in the same room, and in 2v2 it is worse
   * than that — a partner is somebody you are supposed to be playing WITH.
   *
   * What goes over the wire is a NUMBER, never a sentence. The phrases live
   * in the client, the same eight for everybody, so there is nothing to
   * sanitise, nothing to translate on the server, and no way to use the
   * table to say something that is not on the list. That is the whole
   * moderation policy, and it is the reason there is no free text.
   *
   * The limit is per person and generous enough to be invisible in play
   * (a phrase every couple of seconds) while making it pointless to try to
   * bury somebody's screen.
   * ---------------------------------------------------------------- */
  const EMOTE_COUNT = 8;          // must match SAYINGS in public/js/emote.js
  const EMOTE_GAP = 1800;         // ms between one player's phrases
  const EMOTE_BURST = 4;          // and no more than this in
  const EMOTE_WINDOW = 12000;     // this long, however patient they are

  on("emote", (msg) => {
    const room = roomOf(socket);
    if (!room) return;
    const p = room.players.find((x) => x.id === socket.id);
    if (!p || p.bot) return;

    const i = Math.floor(Number(msg.i));
    if (!(i >= 0 && i < EMOTE_COUNT)) return;

    const now = Date.now();
    const sent = (p.emotes || []).filter((t) => now - t < EMOTE_WINDOW);
    if (sent.length >= EMOTE_BURST) return;
    if (sent.length && now - sent[sent.length - 1] < EMOTE_GAP) return;
    sent.push(now);
    p.emotes = sent;

    /* Sent to everyone including the sender, so that what a player sees on
       their own screen is what the others are seeing — if it was swallowed
       by the limit, it should not appear for them either. */
    room.players.forEach((q) => {
      const s = io.sockets.sockets.get(q.id);
      if (s) s.emit("emote", { seat: p.seat, i, mine: q.seat === p.seat });
    });
  });


  /* Giving a held chair up from somewhere else — the front page offers it
     next to the way back, because a chair that can only be given up from
     the table it belongs to cannot be given up at all by somebody whose
     phone died. The token is what proves the chair is theirs, the same as
     it does for coming back. */
  on("giveUpSeat", (msg) => {
    const held = chairOf(msg && msg.token);
    if (!held) return socket.emit("atTable", null);
    const { room, p } = held;
    p.id = socket.id;                 // so the seat is found the ordinary way
    socket.data.roomId = room.id;
    leave(socket, true);
    socket.emit("atTable", null);     // and the front page stops offering it
  });
  on("disconnect", () => leave(socket, false)); // dropped — hold the seat

  // Coming back after a drop: the browser remembers a token, we match it to the
  // held seat and carry on from exactly where the hand was.
  /* Both games share the room, the held seat, the pause and the reconnect —
     only the turn-taker differs. Reaching for the domino one on a ბურა table
     is why a dropped ბურა player could not get back in: it reads a board that
     table has not got, threw, and the state never went out. */
  function carryOn(room) {
    if (room.game === "bura") { buraAdvance(room); return; }
    if (room.game === "joker") { jokerAdvance(room); return; }
    if (room.game === "nardi") { nardiAdvance(room); return; }
    if (room.game === "damka") { damkaAdvance(room); return; }
    advance(room);
  }
  function resumeRound(room) {
    if (room.game === "joker") { jokerNextHand(room); return; }
    if (room.game === "nardi") {
      Nardi.nextRound(room.n);
      room.reveal = null;
      room.phase = "play";
      nardiAdvance(room);
      return;
    }
    if (room.game !== "bura") { startRound(room, false); return; }
    Bura.nextRound(room.b);
    room.lastTrick = null;
    room.reveal = null;
    room.phase = "play";
    buraAdvance(room);
  }

  /* The table goes on from wherever it stands. Between hands there is nothing
     to play on with: the next one is dealt by its own timer, or here if that
     timer has already come and gone while everybody was waiting. Playing on
     regardless finished the same hand twice and wrote it down twice. */
  function goOn(room) {
    refreshPause(room);
    if (room.paused) { pushState(room); return; }
    if (room.phase === "roundEnd") {
      if (room.pendingNextRound) { room.pendingNextRound = false; resumeRound(room); return; }
      pushState(room);
      return;
    }
    if (room.phase === "play" || room.phase === "draw") { carryOn(room); return; }
    pushState(room);
  }

  /* "Am I still at a table?" The front page asks this the moment it opens, so
     a player who closed the tab, lost the tunnel or simply wandered off is put
     back where they were rather than being offered a fresh game. A chair given
     up on purpose is not a chair to go back to. */
  on("whereAmI", ({ token }) => {
    const held = chairOf(token);
    if (!held) return socket.emit("atTable", null);
    const { room, p } = held;
    socket.emit("atTable", {
      game: room.game, size: room.size, code: room.code,
      variant: room.variant, phase: room.phase,
      seat: p.seat, playing: room.phase !== "wait",
    });
  });

  on("resume", ({ token, game }) => {
    const held = chairOf(token);
    if (!held) return socket.emit("resumeFailed");
    const { room, p } = held;
    /* The chair is found by token alone, so a screen can be asked to take back
       a chair at a table it does not know how to draw: the ჯოკერი screen
       reloaded while the held chair is at a ბურა table. It says which game it
       is, and a screen that has come to the wrong table is turned away — the
       front page knows which screen the chair belongs to. */
    if (game && game !== room.game) return socket.emit("resumeFailed");
    clearTimeout(p.dropTimer); p.dropTimer = null;
    p.id = socket.id; p.online = true;
    // whatever the computer was doing in their chair, it stops
    p.away = false; p.bot = false;
    socket.data.roomId = room.id;
    socket.join(room.id);
    say(room, `${p.name} დაბრუნდა`);
    /* A table that was waiting goes on. One that was not — the computer had
       taken their turns — only has to be stopped if the turn is theirs right
       now; anybody else's clock is left exactly where it stands. */
    if (room.paused || onClock(room) === p) goOn(room);
    else pushState(room);
  });

  /* Leaving, and being away.

     `quit` means the player was ASKED whether they meant it and said yes. Every
     other way of vanishing — the phone sleeping, the tunnel, closing the tab —
     is being away, and being away does not give up your chair.

     A held chair is held for as long as the table is there. What happens while
     it is empty depends on how many are at it:

     · four players — the computer plays their turns and the others play on.
       The chair is still theirs and they take it back the moment they return.
     · two players — there is nobody to play on with. The clock runs, and when
       it is out the match goes to the player who stayed.

     The player is put back at that table from anywhere, even from the front
     page: the browser remembers a token and the server remembers the chair. */
  function leave(sock, quit) {
    const room = roomOf(sock);
    if (!room) return;
    const p = room.players.find((x) => x.id === sock.id);
    sock.data.roomId = null;
    if (!p) return;

    // before the match starts (or after it ends) a leaver is simply removed
    if (room.phase === "wait" || room.phase === "over") {
      room.players = room.players.filter((x) => x.id !== sock.id);
      clearTimeout(p.dropTimer);
      clearAuto(room);
      const empty = room.phase === "over"
        ? !room.players.some((x) => io.sockets.sockets.has(x.id))
        : room.players.length === 0;
      if (empty) { closeRoom(room); return; }
      if (room.phase === "wait") {
        say(room, `${p.name} გავიდა — ${room.players.length}/${room.size}`);
        pushState(room);
      }
      return;
    }

    // said yes to the question: the chair is given up for good
    if (quit) {
      p.gone = true;
      clearTimeout(p.dropTimer);
      if (abandonSeat(room, p).dead) { endMatchEarly(room, p.name); return; }
      // the table plays on without them; the match is lost from this moment,
      // not whenever the others happen to finish it
      if (room.g || room.b || room.j) awardMatch(room, p, false);
      goOn(room);
      return;
    }

    // away: hold the chair, and hold the table for a moment in case it is a blink
    acted(room);                       // what they used is used
    clearClock(room);                  // and nobody's runs while the table waits
    p.online = false;
    p.id = null;
    room.paused = true;
    room.resumeBy = Date.now() + RECONNECT_GRACE;
    say(room, `${p.name} — კავშირი გაწყდა, ველოდებით…`);
    pushState(room);
    /* One wait per player, not one per table: with a single timer the second
       to drop cancelled the wait for the first, and the table stood paused for
       good. */
    clearTimeout(p.dropTimer);
    p.dropTimer = later(() => {
      p.dropTimer = null;
      if (!rooms.has(room.id) || p.online || p.gone || room.phase === "over") return;
      if (room.size === 4) {
        /* Four at the table: the computer sits in for them and the game goes
           on. The chair stays theirs — nothing here gives it away. */
        p.away = true; p.bot = true;
        say(room, `${p.name} — ადგილი დაცულია, ქვებს კომპიუტერი აგრძელებს`);
        goOn(room);
        return;
      }
      // two at the table: their time is out, and the match goes to the other
      say(room, `${p.name} — დრო ამოიწურა`);
      endMatchEarly(room, p.name);
    }, RECONNECT_GRACE);
  }

  /* A match that ends because somebody walked out, or never came back, is
     still a match: the players who stayed won it and the one who went lost
     it. The screen says as much before anybody gives a chair up — "the match
     is lost" — so the books have to agree with the warning.

     `gone` marks the one it goes against: whoever pressed the button, or
     whoever ran out of time. Anybody else at the table stayed. */
  function endMatchEarly(room, name) {
    room.phase = "over"; room.paused = false;
    clearClock(room);
    room.players.forEach((o) => {
      const stayed = !o.gone && !o.away && o.online !== false;
      awardMatch(room, o, stayed);
      const s2 = io.sockets.sockets.get(o.id);
      if (s2) s2.emit("opponentLeft", { name });
      if (s2) s2.emit("matchOver", {
        youWon: stayed, scores: null, myTeam: o.team, target: room.target, size: room.size,
        progress: o.profile ? summarise(o.profile) : null,
        settled: o.lastSettle || null, rating: o.lastRating || null, earned: o.lastEarned || [], early: true,
      });
      o.lastEarned = [];
    });
    pushState(room);
  }
});

// Hosting providers hand the port over in an env var; 3000 is the local default.
const PORT = process.env.PORT || 3000;
// 0.0.0.0 so other devices reach it — your phone on the same Wi-Fi, or the
// host's router once this is deployed.
server.listen(PORT, "0.0.0.0", () => {
  console.log(`✅ Domino server running on port ${PORT}`);
});

// A host restarting us sends SIGTERM; finish writing before going quiet, or
// somebody loses the match they just won.
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, async () => {
    try { await store.close(); } catch (err) {}
    process.exit(0);
  });
}
