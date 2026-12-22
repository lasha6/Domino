/* =====================================================================
   The house's own icons, and how its windows behave.

   The screens are written with an emoji where a sign belongs — 🪙 100 is
   readable in the source and costs nothing to type. But an emoji is somebody
   else's picture: another one on every phone, in colours that have nothing to
   do with this table. So each of them is swapped here for a drawn one, in the
   colour of the words around it, the moment it lands on the page.

   One place does it for every screen, a toast and a dialog included, which is
   why no screen has to know. The sentence is translated BEFORE it is cut up
   around its icon: the dictionary knows whole lines (js/i18n.js), and half a
   line would stay Georgian.

   Loaded in the head, after i18n.js. Styles: css/ui.css.
   ===================================================================== */
(function (global) {
  "use strict";
  const doc = global.document;

  // 24 × 24, one line weight; `F` fills with the text's colour
  const F = 'fill="currentColor" stroke="none"';
  const DRAWN = {
    menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
    sound: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a8 8 0 0 1 0 11"/>',
    mute: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor"/><path d="m16 9.5 5 5m0-5-5 5"/>',
    cup: '<path d="M7.5 4h9v5.5a4.5 4.5 0 0 1-9 0zM7.5 5.5H4.2c0 3 1.3 4.8 3.6 5M16.5 5.5h3.3c0 3-1.3 4.8-3.6 5M12 14v3.5M8.5 20h7M9.5 20c0-1.7 1-2.5 2.5-2.5s2.5.8 2.5 2.5"/>',
    bag: '<path d="M5.5 8.5h13l1 11.5h-15zM8.7 11V7.3a3.3 3.3 0 0 1 6.6 0V11"/>',
    user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.8 20c.6-4 3.4-5.8 7.2-5.8s6.6 1.8 7.2 5.8"/>',
    users: '<circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 19.5c.5-3.6 2.9-5.2 6.2-5.2s5.7 1.6 6.2 5.2M15.5 5.4a3.3 3.3 0 0 1 0 6.2M17.5 14.7c2.1.6 3.4 2.2 3.7 4.8"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2.5"/><path d="M10 10h4v4h-4zM9.5 6V3M14.5 6V3M9.5 21v-3M14.5 21v-3M6 9.5H3M6 14.5H3M21 9.5h-3M21 14.5h-3"/>',
    play: '<path d="M8 5.2c0-.9 1-1.4 1.7-.9l9.3 6.8c.6.4.6 1.3 0 1.8l-9.3 6.8c-.7.5-1.7 0-1.7-.9z" ' + F + '/>',
    back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    book: '<path d="M12 6.5C10 5 7.3 4.5 4 4.7v13.6c3.3-.2 6 .3 8 1.7 2-1.4 4.7-1.9 8-1.7V4.7c-3.3-.2-6 .3-8 1.8zM12 6.5V20"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17"/>',
    ticket: '<path d="M3.5 7h17v3.2a1.9 1.9 0 0 0 0 3.6V17h-17v-3.2a1.9 1.9 0 0 0 0-3.6zM14 7v2M14 11v2M14 15v2"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.3 10.5V7.7a3.7 3.7 0 0 1 7.4 0v2.8M12 14.3v2"/>',
    fast: '<circle cx="13" cy="13" r="7.5"/><path d="M13 9v4l2.8 1.8M10.5 2.8h5M2.5 10h2M1.8 14h2.4"/>',
    bolt: '<path d="M13.5 3 5.5 13.5h5.7L10.5 21l8-10.5h-5.7z" ' + F + '/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" ' + F + '/>',
    crown: '<path d="m4 17.5-1.2-10L8 11l4-6.5L16 11l5.2-3.5-1.2 10z" ' + F + '/><path d="M5 20.5h14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    coin: '<circle cx="12" cy="12" r="9.2" fill="#8a5f17" stroke="none"/><circle cx="12" cy="11.4" r="8.8" fill="#e9b949" stroke="none"/><circle cx="12" cy="11.4" r="6.3" fill="#f7d67c" stroke="#b9862a" stroke-width="1"/><path d="m12 7.6 1.2 2.5 2.7.3-2 1.9.6 2.7-2.5-1.4L9.5 15l.6-2.7-2-1.9 2.7-.3z" fill="#a87420" stroke="none"/>',
    gem: '<path d="M7 4.5h10l4 5.5-9 10L3 10z" fill="#43b4e0" stroke="none"/><path d="M7 4.5 8.3 10H3zM17 4.5 15.7 10H21z" fill="#8ddcf5" stroke="none"/><path d="M8.3 10h7.4L12 20z" fill="#2a8fbd" stroke="none"/><path d="M7 4.5h10L15.7 10H8.3z" fill="#c9f1fd" stroke="none"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.3 2"/>',
    list: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
    cap: '<path d="m2.5 9.5 9.5-5 9.5 5-9.5 5zM6.5 12v4.5c3.3 2.4 7.7 2.4 11 0V12M21 10v5.5"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
    chair: '<path d="M7 3.5v9.5h10V3.5M7 7h10M5.5 13h13v3h-13zM7 16v4.5M17 16v4.5"/>',
    turn: '<path d="M4.5 11a7.7 7.7 0 0 1 13.5-4M18.5 3.5V7.5h-4M19.5 13A7.7 7.7 0 0 1 6 17M5.5 20.5V16.5h4"/>',
    star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.9-5.3 2.9 1.1-5.9L3.5 9.7l5.9-.8z" ' + F + '/>',
    burst: '<path d="M12 2.5 13.7 8l5-2.7L16 10.3l5.5 1.7-5.5 1.7 2.7 5-5-2.7-1.7 5.5-1.7-5.5-5 2.7 2.7-5L2.5 12 8 10.3l-2.7-5 5 2.7z"/>',
    deal: '<rect x="8" y="3.5" width="11" height="15.5" rx="2"/><path d="M5.2 7 4 17.8A2 2 0 0 0 5.8 20l6 .6"/>',
    down: '<path d="m6.5 9.5 5.5 5.5 5.5-5.5"/>',
  };
  const SIGN = {
    "☰": "menu", "🔊": "sound", "🔇": "mute", "🏆": "cup", "🛒": "bag", "👤": "user", "👥": "users",
    "🤖": "cpu", "▶": "play", "←": "back", "📖": "book", "🌐": "globe", "🎟": "ticket", "🔒": "lock",
    "🚀": "fast", "⚡": "bolt", "🎯": "target", "👑": "crown", "➕": "plus", "🪙": "coin", "💎": "gem",
    "⏱": "clock", "📋": "list", "🎓": "cap", "📱": "phone", "🪑": "chair", "🔄": "turn", "🎉": "star",
    "★": "star", "💥": "burst", "🃏": "deal", "▾": "down",
  };
  const ANY = new RegExp("(" + Object.keys(SIGN).join("|") + ")\\uFE0F?", "u");

  function icon(name) {
    const box = doc.createElement("span");
    box.className = "ic ic-" + name;
    box.setAttribute("aria-hidden", "true");
    box.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
      + ' stroke-linecap="round" stroke-linejoin="round">' + DRAWN[name] + "</svg>";
    return box;
  }

  const LEAVE = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, TITLE: 1, svg: 1 };
  function swap(text) {
    const at = text.parentNode;
    if (!at || LEAVE[at.nodeName] || !ANY.test(text.nodeValue)) return;
    const said = global.I18N && !(at.closest && at.closest("[data-raw]"))
      ? global.I18N.t(text.nodeValue) : text.nodeValue;
    const parts = said.split(ANY), out = doc.createDocumentFragment();
    parts.forEach((p, i) => {
      if (i % 2) out.appendChild(icon(SIGN[p]));
      else if (p) out.appendChild(doc.createTextNode(p));
    });
    at.replaceChild(out, text);
  }
  function walk(n) {
    if (n.nodeType === 3) return swap(n);
    if (n.nodeType !== 1 || LEAVE[n.nodeName]) return;
    // a screen that carries no emoji at all names its sign instead
    const named = n.getAttribute("data-ic");
    if (named && DRAWN[named] && !n.firstChild) { n.appendChild(icon(named)); return; }
    for (let c = n.firstChild, next; c; c = next) { next = c.nextSibling; walk(c); }
  }
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") swap(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(doc.documentElement, { childList: true, subtree: true, characterData: true });
  if (doc.body) walk(doc.body);

  /* ---------------- windows ----------------
     The way out of a lobby window is its own ✕; the dark around it and Escape
     are the same button. A window without one — the first question, a result —
     has no way round it, and gets none here. */
  const wayOut = (o) => {
    const b = o && o.querySelector(".roomClose");
    return b && b.offsetParent !== null ? b : null;
  };
  doc.addEventListener("click", (e) => {
    if (!e.target.classList || !e.target.classList.contains("roomOverlay")) return;
    const b = wayOut(e.target);
    if (b) b.click();
  });
  doc.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const open = doc.querySelectorAll(".roomOverlay.show");
    const b = wayOut(open[open.length - 1]);
    if (b) b.click();
  });

  /* ---------------- a number that has moved ----------------
     The score, the price, the bid: each is a figure in a bar nobody is looking
     at. When one changes it gives a single beat, so the eye goes to it once and
     the player knows what the move was worth. A clock is always moving and is
     left alone. */
  const calm = global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const COUNTS = ".score b, .stat:not(.bankStat) b, .jkScores b, .cur b, .foe .cnt";
  const last = new WeakMap();
  function beat(el) {
    const now = el.textContent, was = last.get(el);
    last.set(el, now);
    if (was === undefined || was === now || !el.animate || calm) return;
    el.style.display = "inline-block";
    el.animate([{ transform: "scale(1)" }, { transform: "scale(1.45)", offset: .35 }, { transform: "scale(1)" }],
               { duration: 420, easing: "cubic-bezier(.2,.8,.3,1)" });
  }
  doc.addEventListener("DOMContentLoaded", () => {
    doc.querySelectorAll(COUNTS).forEach((el) => last.set(el, el.textContent));
    new MutationObserver((list) => {
      const hit = new Set();
      for (const m of list) {
        const at = m.target.nodeType === 3 ? m.target.parentElement : m.target;
        const el = at && at.closest(COUNTS);
        if (el) hit.add(el);
      }
      hit.forEach(beat);
    }).observe(doc.body, { childList: true, subtree: true, characterData: true });
  });

  global.UI = { icon };
})(window);
