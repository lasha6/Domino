/* =====================================================================
   Celebration effects — confetti and the way a result lands on screen.
   The things themselves (cup, medal, what broke) are renders in `art/`,
   from tools/blender/results.py; what moves and shines is CSS in ui.css.
   ===================================================================== */
(function (global) {
  "use strict";

  const COLOURS = ["#f2cd7e", "#c2913c", "#fffdf6", "#7ce9a6", "#8fd4ff", "#e8dfc8"];

  // Gold-and-bone confetti raining down the screen.
  function confetti(count, opts) {
    const o = opts || {};
    const layer = document.createElement("div");
    layer.className = "confetti";
    document.body.appendChild(layer);
    const n = count || 60;
    for (let i = 0; i < n; i++) {
      const c = document.createElement("i");
      c.className = "conf";
      const size = 6 + Math.random() * 8;
      c.style.left = Math.random() * 100 + "vw";
      c.style.width = size + "px";
      c.style.height = size * (0.6 + Math.random() * 1.2) + "px";
      c.style.background = COLOURS[(Math.random() * COLOURS.length) | 0];
      c.style.animationDuration = (1.6 + Math.random() * 1.6) + "s";
      c.style.animationDelay = (Math.random() * (o.spread || 0.5)) + "s";
      c.style.setProperty("--spin", (Math.random() * 1080 - 540) + "deg");
      c.style.setProperty("--drift", (Math.random() * 160 - 80) + "px");
      if (Math.random() < 0.3) c.style.borderRadius = "50%";
      layer.appendChild(c);
    }
    setTimeout(() => { if (layer.parentNode) layer.remove(); }, 4200);
  }

  /* ---------------- how it ended ----------------
     One window for all five games, and five ways for it to feel:
       win       the match — a cup, light behind it, sparks
       hand      one round of it — a medal
       lose      the match — the game's own thing lands, and breaks in two
       handLose  one round of it — the same thing, only cracked
       draw      two of them leaning together
     What breaks belongs to the table it broke on: a tile in domino, a die in
     nardi, a checker in damka, and in the card games a card, which tears.   */
  const KINDS = ["win", "hand", "lose", "handLose", "draw"];
  const page = (global.location && global.location.pathname) || "";
  const GAME = ["nardi", "damka", "joker", "bura"].find((g) => page.includes(g)) || "domino";
  const PAPER = GAME === "bura" || GAME === "joker";
  const LOST = ["t", "b", "w"].map((h) => "res-lose-" + GAME + "-" + h);     // two halves, and the whole over them
  const EVEN = "res-draw-" + (GAME === "damka" || GAME === "bura" ? GAME : "domino");   // the other two never draw
  const PICS = { win: ["res-win"], hand: ["res-hand"], draw: [EVEN], lose: LOST, handLose: LOST };
  // a word from the table; a single round does not need one
  const WORDS = {
    win: ["ოსტატურად ითამაშე!", "დღეს შენი დღეა!", "მაგიდა შენია!"],
    lose: ["შემდეგი შენი იქნება!", "ოსტატებიც აგებენ", "ბედი შემოტრიალდება"],
    draw: ["ძალები თანაბარია"],
  };
  const BREAKS = 460;                       // ms until it gives way; ui.css keeps the same time

  function art(kind) {
    const box = document.createElement("div");
    box.className = "rsArt rs-" + kind + " of-" + GAME;
    box.setAttribute("aria-hidden", "true");
    const rays = document.createElement("i");
    rays.className = "rsRays";
    const thing = document.createElement("div");
    thing.className = "rsThing";
    PICS[kind].forEach((n, i) => {
      const im = document.createElement("img");
      im.src = "art/" + n + ".webp"; im.alt = ""; im.className = "rsPic p" + i;
      thing.appendChild(im);
    });
    box.appendChild(rays);
    box.appendChild(thing);
    const bits = kind === "win" ? 16 : kind === "hand" ? 10 : kind === "lose" ? 11 : 0;
    for (let i = 0; i < bits; i++) {
      const b = document.createElement("i");
      b.className = "rsBit";
      const a = kind === "lose" ? (Math.random() - .5) * 150 : i / bits * 360 + Math.random() * 14;
      const far = 60 + Math.random() * 55;  // % of the picture's own size, so it scales with it
      b.style.setProperty("--x", (Math.sin(a * Math.PI / 180) * far).toFixed(1));
      b.style.setProperty("--y", (-Math.cos(a * Math.PI / 180) * far).toFixed(1));
      b.style.setProperty("--s", (.6 + Math.random() * .9).toFixed(2));
      b.style.setProperty("--r", Math.round(Math.random() * 500 - 250) + "deg");
      b.style.setProperty("--w", Math.round(Math.random() * 260) + "ms");
      box.appendChild(b);
    }
    return box;
  }

  /* Dress a result window for the way it ended. The window keeps its own title,
     line and buttons; they are only moved into a column beside the picture. */
  function result(modalEl, how) {
    if (!modalEl) return;
    const kind = how === true ? "win" : how === false ? "lose" : how;
    if (!KINDS.includes(kind)) return;
    let body = modalEl.querySelector(".rsBody");
    if (!body) {
      body = document.createElement("div");
      body.className = "rsBody";
      while (modalEl.firstChild) body.appendChild(modalEl.firstChild);
      modalEl.appendChild(body);
    }
    const old = modalEl.querySelector(".rsArt");
    if (old) old.remove();
    modalEl.insertBefore(art(kind), body);

    let word = body.querySelector(".rsWord");
    if (!word) {
      word = document.createElement("div");
      word.className = "rsWord";
      const h = body.querySelector("h2");
      h.parentNode.insertBefore(word, h.nextSibling);
    }
    const w = WORDS[kind] || [];
    word.textContent = w.length ? w[(Math.random() * w.length) | 0] : "";

    [modalEl, modalEl.parentElement].forEach((el) => {
      KINDS.forEach((k) => el.classList.remove("rs-" + k));
      void el.offsetWidth;                  // restart the animations
      el.classList.add("rs", "rs-" + kind);
    });
    if (kind === "lose" || kind === "handLose")
      setTimeout(() => { if (global.Sound) global.Sound.play(PAPER ? "tear" : "crack"); }, BREAKS);
  }

  // asked for early, so the cup is there when the window is
  function ready() {
    if (!document.getElementById("resultOverlay")) return;
    [].concat(...Object.values(PICS)).forEach((n) => { new Image().src = "art/" + n + ".webp"; });
  }
  if (document.readyState === "complete") setTimeout(ready, 1500);
  else global.addEventListener("load", () => setTimeout(ready, 1500));

  // A small burst for winning a single hand.
  function cheer() { confetti(22, { spread: 0.25 }); }

  global.Fx = { confetti, result, art, cheer };
})(window);
