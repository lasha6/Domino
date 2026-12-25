/* =====================================================================
   Sound.

   The sounds are recordings of nothing: `tools/sounds.py` builds each one out
   of what the thing is made of — bone on felt over a table, a turned disc on
   a hollow walnut case, dice in a closed hand, paper let go of. They ship in
   `snd/`, so the installed app still needs no network, and every one that is
   heard often has three or four versions, because the same knock forty times
   a match is how you can tell a machine is making it.

   Until a file has arrived — or if it never does — the effect is synthesised
   on the spot, so nothing is ever silent.

   Browsers refuse to start audio until the player touches something, so the
   context is created lazily and unlocked on the first gesture.
   ===================================================================== */
(function (global) {
  "use strict";

  const KEY = "dominoMuted";
  let ctx = null, master = null, unlocked = 0;

  function muted() { return localStorage.getItem(KEY) === "1"; }
  function setMuted(v) {
    localStorage.setItem(KEY, v ? "1" : "0");
    if (master) master.gain.value = v ? 0 : 0.9;
    return v;
  }
  function toggle() { return setMuted(!muted()); }

  function ensure() {
    if (ctx) return ctx;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted() ? 0 : 0.9;
    master.connect(ctx.destination);
    decodeAll();
    return ctx;
  }
  /* The first tap anywhere is what lets audio start. Asked again on every
     touch: iPhone suspends the context whenever the app is left or a call
     comes in, and a game that came back silent stayed silent. */
  function unlock() {
    const c = ensure();
    if (c && c.state !== "running" && c.resume) { const p = c.resume(); if (p && p.catch) p.catch(() => {}); }
    if (!c || c.state !== "running") unlocked = Date.now();
  }
  ["pointerdown", "pointerup", "keydown", "touchend"].forEach((e) =>
    global.addEventListener(e, unlock, { once: false, passive: true }));

  /* ---------------- the recordings ---------------- */
  // name -> [file, how many versions, loudness]
  const BANK = {
    place: ["place", 4, 1], draw: ["draw", 3, .9], wash: ["wash", 1, .8],
    checker: ["checker", 4, 1], lay: ["lay", 3, .8], take: ["take", 1, 1], boardOpen: ["boardOpen", 1, .95],
    diceShake: ["diceShake", 1, .8], diceLand: ["diceLand", 3, 1], diceDouble: ["diceDouble", 1, .8],
    card: ["card", 4, 1], deal: ["deal", 3, 1], shuffle: ["shuffle", 1, .85],
    score: ["score", 1, .7], turn: ["turn", 1, .8], warn: ["warn", 1, .8], tick: ["tick", 1, .8], boom: ["boom", 1, .9],
    tap: ["tap", 1, .8], handWin: ["handWin", 1, .85], handLose: ["handLose", 1, .8], win: ["win", 1, .95], lose: ["lose", 1, .85],
    crack: ["crack", 1, .9], tear: ["tear", 1, .9],
  };
  const LONG = ["wash", "boardOpen", "shuffle", "score", "diceDouble", "boom", "handWin", "handLose", "win", "lose"];
  const COMMON = ["tap", "turn", "warn", "tick", "boom", "score", "handWin", "handLose", "win", "lose"];
  const TABLES = {
    bone: ["place", "draw", "wash", "crack"],
    wood: ["checker", "lay", "take", "boardOpen", "diceShake", "diceLand", "diceDouble", "crack"],
    card: ["card", "deal", "shuffle", "tear"],
  };
  const raw = {}, clips = {}, last = {};
  let voice = {};

  function fetchClip(name) {
    const [file, n] = BANK[name];
    for (let i = 0; i < n; i++) {
      const id = file + (n > 1 ? i : "");
      if (raw[id] || clips[id] || !global.fetch) continue;
      raw[id] = "asked";
      global.fetch("snd/" + id + (LONG.includes(name) ? ".mp3" : ".wav"))
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then((b) => { raw[id] = b; decode(id); })
        .catch(() => { raw[id] = null; });
    }
  }
  function decode(id) {
    const b = raw[id];
    if (!ctx || !b || b === "asked") return;
    raw[id] = "asked";
    // the callback form: older WebViews and Safaris have no promise here
    try { ctx.decodeAudioData(b, (a) => { clips[id] = a; }, () => {}); } catch (e) { /* synth it is */ }
  }
  function decodeAll() { Object.keys(raw).forEach(decode); }

  /* What this table is made of. A screen says so once, and from then on only
     its own sounds are carried — and `place` means a checker on wood where
     there are checkers. */
  function use(kind) {
    voice = kind === "wood" ? { place: "checker" } : kind === "card" ? { place: "card" } : {};
    (TABLES[kind] || []).concat(COMMON).forEach(fetchClip);
  }

  // things that are heard when they land, not when they are let go of
  const LANDS = { place: 1, checker: 1, card: 1, take: 1 };
  const lagOf = (name) => (LANDS[name] && global.Motion ? global.Motion.lag() : 0);

  function clip(name, delay, rate, gain, length) {
    const def = BANK[name];
    if (!def || !ctx || ctx.state !== "running") return false;
    const n = def[1];
    let k = n > 1 ? Math.floor(Math.random() * n) : 0;
    if (n > 1 && k === last[name]) k = (k + 1) % n;       // never the same one twice running
    const buf = clips[def[0] + (n > 1 ? k : "")];
    if (!buf) { if (raw[def[0] + (n > 1 ? k : "")] === null) fetchClip(name); return false; }   // it failed once: ask again
    last[name] = k;
    const t0 = ctx.currentTime + delay;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf;
    s.playbackRate.value = rate * (n > 1 ? .97 + Math.random() * .06 : 1);
    g.gain.value = def[2] * gain * (n > 1 ? .85 + Math.random() * .15 : 1);
    if (length && length < buf.duration) {
      g.gain.setValueAtTime(g.gain.value, t0 + length * .8);
      g.gain.linearRampToValueAtTime(0.0001, t0 + length);
    }
    s.connect(g); g.connect(master);
    s.start(t0);
    return true;
  }

  /* ---------------- building blocks, for when there is no file ---------------- */
  let wait = 0;
  function noise(dur, freq, q, gain, decay, delay) {
    const c = ensure(); if (!c || muted()) return;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = "bandpass";
    bp.frequency.value = freq; bp.Q.value = q;
    const g = c.createGain(); g.gain.value = gain;
    src.connect(bp).connect(g).connect(master);
    src.start(c.currentTime + wait + (delay || 0));
  }
  function tone(freq, dur, gain, type, delay, endFreq) {
    const c = ensure(); if (!c || muted()) return;
    const t0 = c.currentTime + wait + (delay || 0);
    const o = c.createOscillator(); o.type = type || "sine";
    o.frequency.setValueAtTime(freq, t0);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  const knock = (f, v) => { noise(0.06, f, 1.2, 0.4 * v, 9); tone(170, 0.09, 0.22 * v, "triangle", 0, 105); };
  const S = {
    place() { knock(2100, 1); },
    checker() { knock(1500, 1); },
    take() { knock(1500, 1); noise(0.05, 1800, 1.2, 0.3, 9, 0.07); },
    draw() { noise(0.07, 1200, 1.4, 0.3, 9); },
    wash() { for (let i = 0; i < 9; i++) noise(0.03, 2200, 1.4, 0.12, 9, i * 0.09); },
    card() { noise(0.055, 3400, 0.9, 0.30, 16); noise(0.09, 900, 1.6, 0.16, 7); },
    deal() { noise(0.05, 2600, 1.0, 0.18, 12); },
    shuffle() { for (let i = 0; i < 14; i++) noise(0.012, 3000, 1, 0.16, 8, i * 0.03); },
    lay() { knock(1700, .5); },
    score() { tone(784, 0.16, 0.22, "triangle"); tone(1175, 0.22, 0.18, "triangle", 0.08); },
    turn() { tone(880, 0.14, 0.16, "sine"); },
    warn() { tone(330, 0.11, 0.2, "square"); },
    tick(urgency) {
      const u = Math.min(1, Math.max(0, urgency || 0));
      noise(0.035, 1400 + u * 2200, 3 + u * 3, 0.14 + u * 0.2, 14);
    },
    boom() { noise(0.5, 120, 0.6, 0.5, 2); tone(90, 0.6, 0.35, "sine", 0, 45); },
    handWin() { tone(659, 0.16, 0.3, "triangle"); tone(880, 0.24, 0.26, "triangle", 0.1); },
    handLose() { tone(392, 0.2, 0.26, "triangle"); tone(294, 0.3, 0.22, "triangle", 0.12); },
    win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.4, 0.3, "triangle", i * 0.1)); },
    lose() { [440, 392, 330, 262].forEach((f, i) => tone(f, 0.34, 0.28, "triangle", i * 0.14)); },
    diceShake(secs) {
      const dur = secs || 0.55;
      for (let i = 0; i < 11; i++) noise(0.026, 2300 + Math.random() * 2200, 2.2, 0.08, 13, i / 11 * dur);
    },
    diceLand() { [[0, 1], [0.085, 0.55], [0.155, 0.28]].forEach(([t, v]) => noise(0.055, 2600 - t * 3000, 1.3, 0.42 * v, 9, t)); },
    diceDouble() { tone(988, 0.16, 0.18, "triangle", 0.02); tone(1319, 0.22, 0.14, "sine", 0.1); },
    boardOpen() { noise(0.30, 420, 0.8, 0.10, 3, 0.1); noise(0.16, 260, 0.7, 0.34, 5, 1.4); },
    tear() { for (let i = 0; i < 12; i++) noise(0.03, 2600 + i * 180, 0.9, 0.16 + i * 0.012, 6, i * 0.026); },
    crack() { noise(0.09, 1700, 0.8, 0.5, 6); knock(1300, 1); noise(0.04, 3200, 1.2, 0.2, 9, 0.07); },
    tap() { noise(0.03, 2600, 1.6, 0.18, 12); },
  };

  function play(name, ...args) {
    try {
      name = voice[name] || name;
      if (!S[name] || muted()) return;
      // before the first touch there is nothing to play through, and asking
      // for it anyway only queues a burst of old sounds for that first touch
      if (!ensure() || (ctx.state !== "running" && Date.now() - unlocked > 400)) return;
      const late = lagOf(name) / 1000;
      const u = name === "tick" ? Math.min(1, Math.max(0, args[0] || 0)) : 0;
      if (clip(name, late, 1 + u * .5, name === "tick" ? .6 + u * .6 : 1,
               name === "diceShake" ? args[0] : 0)) return;
      wait = late;
      S[name](...args);
    } catch (e) { /* audio must never break the game */ }
    finally { wait = 0; }
  }

  global.Sound = { play, muted, setMuted, toggle, unlock, use, lagOf: (n) => lagOf(voice[n] || n), names: Object.keys(S) };
})(window);
