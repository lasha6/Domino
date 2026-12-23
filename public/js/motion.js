/* =====================================================================
   Pieces move. They do not vanish from one place and appear in another.

   Every screen here draws itself from the state of the game: it empties the
   table and puts back what is on it now. That is the right way to be correct
   and the wrong way to look real, because a checker that was on one point and
   is now on another never travelled between them.

   So this is told, after every drawing, which pieces are on the table and
   where. It remembers what it was told last time, and the difference between
   the two IS the move: something of the same kind left one place and turned
   up in another, and it is carried across the table and set down. Nothing in
   the games has to say what happened — a move, an answer from the server, a
   move taken back and a checker sent to the bar all come out of the same
   comparison.

       Motion.sync("board", {
         parts:[{ root, sel:".chk", slot:el=>"where", kind:el=>"what" }],
         origin:(kind, slot) => ({ rect, flip }),   // came from off the table
         leave: (kind, slot) => rect,               // and went off it: a place,
                                                    // null to be lifted, undefined to vanish
       })

   Nothing depends on any of it. The real piece is already where it belongs;
   it is only hidden while its double is in the air, and a tab in the
   background or a player who asked for less movement never sees a double.
   ===================================================================== */
(function (global) {
  "use strict";

  const doc = global.document;
  const FLY = 300;                 // from the hand to the table
  const seen = {};                 // by table: what was where at the last drawing
  let hinted = null;               // where a dragged piece was let go

  const still = () => !doc || doc.hidden || !doc.body || !doc.body.animate ||
    !!(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);

  let layer = null;
  function air() {
    if (!layer || !layer.isConnected) {
      layer = doc.createElement("div");
      layer.id = "air";
      doc.body.appendChild(layer);
    }
    return layer;
  }

  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };
  const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  const far = (a, b) => { const p = mid(a), q = mid(b); return Math.hypot(p[0] - q[0], p[1] - q[1]); };

  // sizes come from properties set on the table, and the double is not on it
  const CARRY = ["--cd", "--sqz", "--ds"];

  /* A copy of the piece at exactly the size it is drawn, wherever it is drawn:
     the domino table is scaled to fit, so what an element says it measures and
     what it measures on the glass are two different numbers. */
  function double(el, r) {
    const w = el.offsetWidth || r.width, h = el.offsetHeight || r.height;
    const c = el.cloneNode(true);
    const st = global.getComputedStyle(el);
    c.removeAttribute("id");
    c.classList.remove("justPlaced", "deal", "sel", "dim");
    CARRY.forEach((v) => { const x = st.getPropertyValue(v); if (x) c.style.setProperty(v, x); });
    // in shadow on the table is in shadow in the air, or it lands bright and snaps dark
    if (st.filter && st.filter !== "none") c.style.filter = st.filter;
    c.style.cssText += ";position:absolute;left:0;top:0;margin:0;visibility:visible;animation:none;" +
      "transition:none;font-size:" + st.fontSize + ";width:" + w + "px;height:" + h + "px;" +
      "transform-origin:0 0;transform:scale(" + r.width / w + "," + r.height / h + ")";
    /* A tile's halves and dots are sized by the hand they lie in; off it they
       fell back to another size, and the dots jumped as the tile came down. */
    const from = el.querySelectorAll(".dhalf, .dhalf i");
    c.querySelectorAll(".dhalf, .dhalf i").forEach((x, i) => {
      const s = global.getComputedStyle(from[i]);
      x.style.width = s.width; x.style.height = s.height; x.style.flex = "0 0 auto";
    });
    return c;
  }

  function fly(t, now, from, opts) {
    const to = now.rect;
    const hold = doc.createElement("div");
    hold.className = "inAir";
    hold.style.cssText = "left:" + to.left + "px;top:" + to.top + "px;width:" + to.width + "px;height:" + to.height + "px";
    const face = double(now.el, to);
    hold.appendChild(face);
    let back = null;
    if (from.flip && opts.back) {
      back = doc.createElement("div");
      back.className = "airBack";
      back.appendChild(opts.back(now));
      hold.appendChild(back);
    }
    air().appendChild(hold);

    const a = mid(from.rect), b = mid(to), dx = a[0] - b[0], dy = a[1] - b[1];
    /* A domino stands up in the hand and may lie down on the table. It is
       turned on the way, and turned the way that keeps its own ends its own. */
    const up = (r) => r.height > r.width * 1.05, lie = (r) => r.width > r.height * 1.05;
    let turn = 0;
    if (up(from.rect) && lie(to)) turn = from.head === now.head ? 90 : -90;
    else if (lie(from.rect) && up(to)) turn = from.head === now.head ? -90 : 90;
    else if (from.head != null && from.head !== now.head && up(from.rect)) turn = 180;
    const big = (r) => Math.max(r.width, r.height);
    const s0 = Math.max(.2, Math.min(3, big(from.rect) / Math.max(1, big(to))));
    const dist = Math.hypot(dx, dy);
    const lift = Math.min(46, 12 + dist * .10);
    const dur = opts.time || Math.min(460, FLY - 40 + dist * .22);
    const at = (x, y, r, s) => "translate(" + x + "px," + y + "px) rotate(" + r + "deg) scale(" + s + ")";
    const an = hold.animate([
      { transform: at(dx, dy, turn, s0), filter: "drop-shadow(0 3px 3px rgba(0,0,0,.4))", easing: "cubic-bezier(.35,.05,.45,1)" },
      { transform: at(dx * .30, dy * .30 - lift, turn * .25, (s0 * .3 + .7) * 1.12), offset: .62,
        filter: "drop-shadow(0 " + (10 + lift * .5) + "px 9px rgba(0,0,0,.38))", easing: "cubic-bezier(.5,0,.85,.55)" },
      { transform: at(0, 0, 0, 1), filter: "drop-shadow(0 1px 2px rgba(0,0,0,.4))" },
    ], { duration: dur, delay: from.delay || 0, fill: "both" });
    if (back) {
      const half = { duration: dur, delay: from.delay || 0, fill: "both" };
      back.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)", offset: .45 }, { transform: "scaleX(0)" }], half);
      face.animate([{ opacity: 0 }, { opacity: 0, offset: .449 }, { opacity: 1, offset: .45 }, { opacity: 1 }], half);
    }

    now.el.style.visibility = "hidden";
    const f = { slot: now.slot, el: now.el, done: false };
    t.air.set(now.slot, f);
    /* Timers advance where animations sometimes do not, so the piece is put
       down by a timer and the animation is only what it looks like. */
    f.end = () => {
      if (f.done) return;
      f.done = true;
      try { an.cancel(); } catch (e) { /* already gone */ }
      hold.remove();
      f.el.style.visibility = "";
      if (t.air.get(f.slot) === f) t.air.delete(f.slot);
    };
    setTimeout(f.end, dur + (from.delay || 0) + 20);
  }

  function goAway(old, to, delay) {
    const hold = doc.createElement("div");
    hold.className = "inAir";
    const r = old.rect;
    hold.style.cssText = "left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px";
    hold.appendChild(old.copy);
    air().appendChild(hold);
    const a = mid(r), b = to ? mid(to) : [a[0], a[1] - 30];
    const s = to ? Math.max(.25, Math.min(1, Math.max(to.width, to.height) / Math.max(r.width, r.height))) : 1.1;
    hold.animate([
      { transform: "none", opacity: 1, easing: "cubic-bezier(.4,0,.6,1)" },
      { opacity: 1, offset: .7 },
      { transform: "translate(" + (b[0] - a[0]) + "px," + (b[1] - a[1]) + "px) scale(" + s + ")", opacity: 0 },
    ], { duration: 420, delay: delay || 0, fill: "both" });
    setTimeout(() => hold.remove(), 440 + (delay || 0));
  }

  function sync(id, spec) {
    const list = [];
    spec.parts.forEach((p) => {
      if (!p.root) return;
      p.root.querySelectorAll(p.sel).forEach((el) => {
        const kind = p.kind(el), slot = p.slot(el);
        if (kind == null || slot == null) return;
        list.push({ el, kind, slot: slot + "|" + kind, head: el.dataset.head, glide: p.glide !== false });
      });
    });
    const size = global.innerWidth + "x" + global.innerHeight;
    const was = seen[id];
    const t = seen[id] = { at: new Map(), air: was ? was.air : new Map(), size };
    // read everything before anything is written, or the browser lays out per piece
    list.forEach((n) => { n.rect = box(n.el); t.at.set(n.slot, n); });
    const quiet = still() || spec.still || !global.innerWidth;
    if (quiet || (was && was.size !== size) || (!was && !spec.first)) {
      t.air.forEach((f) => f.end());
      list.forEach((n) => { if (spec.leave) n.copy = double(n.el, n.rect); });
      return;
    }
    const before = was ? was.at : new Map();
    const gone = [], come = [];
    before.forEach((o, k) => {
      if (t.at.has(k)) return;
      gone.push(o);
      const f = t.air.get(k);          // swept up before it had landed: one of it, not two
      if (f) f.end();
    });
    list.forEach((n) => {
      const o = before.get(n.slot), f = t.air.get(n.slot);
      if (!o) { come.push(n); return; }
      if (f && !f.done) { f.el = n.el; n.el.style.visibility = "hidden"; return; }
      if (!n.glide || !n.rect.width || !o.rect.width) return;
      // it stayed, but the table shifted under it
      const a = mid(o.rect), b = mid(n.rect), k = n.rect.width / (n.el.offsetWidth || n.rect.width) || 1;
      const dx = (a[0] - b[0]) / k, dy = (a[1] - b[1]) / k;
      if (Math.abs(dx) + Math.abs(dy) > 1.5 && Math.abs(dx) + Math.abs(dy) < 900)
        n.el.animate([{ translate: dx + "px " + dy + "px" }, { translate: "0px 0px" }],
          { duration: 240, easing: "cubic-bezier(.3,0,.2,1)" });
    });

    const hint = hinted && Date.now() - hinted.at < 1600 ? hinted : null;
    let i = 0;
    come.forEach((n) => {
      if (!n.rect.width) return;
      // the nearest of its own kind that is no longer where it was
      let best = -1;
      gone.forEach((o, k) => {
        if (o.kind === n.kind && o.rect.width && (best < 0 || far(o.rect, n.rect) < far(gone[best].rect, n.rect))) best = k;
      });
      let from = null;
      if (best >= 0) { const o = gone.splice(best, 1)[0]; from = { rect: o.rect, head: o.head }; }
      if (hint && hint.kind === n.kind) { from = { rect: hint.rect, head: from && from.head }; hinted = null; }
      else if (!from && spec.origin) {
        const o = spec.origin(n.kind, n.slot.split("|")[0], n.el);
        if (o && o.rect && o.rect.width) from = { rect: o.rect, flip: o.flip, delay: i * (spec.step || 45), head: n.head };
      }
      if (!from) return;
      fly(t, n, from, spec); i++;
      if (spec.onFly && from.flip) spec.onFly(n.slot.split("|")[0], from.delay || 0);
    });
    if (spec.leave) {
      gone.forEach((o, k) => {
        const to = o.copy ? spec.leave(o.kind, o.slot.split("|")[0]) : undefined;
        if (to !== undefined) goAway(o, to, k * 30);
      });
      list.forEach((n) => { n.copy = double(n.el, n.rect); });
    }
  }

  global.Motion = {
    sync, still, box,
    // a piece let go of by a finger starts from the finger, not from its point
    hint(kind, rect) { if (rect && rect.width) hinted = { kind, rect, at: Date.now() }; },
    forget(id) { const t = seen[id]; if (t) t.air.forEach((f) => f.end()); delete seen[id]; },
    // how long a piece is in the air — the sound of it landing waits that long
    lag: () => (still() ? 0 : FLY * .82),
  };
})(typeof window !== "undefined" ? window : this);
