/* =====================================================================
   Shared domino rendering — used by both the vs-computer screen and the
   online screen, so tiles look and behave identically everywhere.

   Layout: the board is drawn like a real table. The chain runs left/right and
   FOLDS onto another row when it gets long; the spinner's arms run up/down and
   fold sideways the same way. At every turn the tile is stood on its other axis
   so it bridges the two runs end-to-end — a fold must never read as a loose
   open end. Several fold combinations are tried and the one that keeps the
   tiles biggest (without any overlap) wins, so nothing ever needs scrolling.
   ===================================================================== */
(function (global) {
  "use strict";

  // Pip layouts in a 3x3 grid (indices 0..8), one map per orientation so a 6
  // reads as two columns standing up and two rows lying down.
  //   0 1 2
  //   3 4 5
  //   6 7 8
  const PATTERNS_V = {0:[],1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
  const PATTERNS_H = {0:[],1:[4],2:[2,6],3:[2,4,6],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,1,2,6,7,8]};

  function half(n, horiz) {
    const p = horiz ? PATTERNS_H[n] : PATTERNS_V[n];
    let c = "";
    for (let i = 0; i < 9; i++) c += '<span class="pip">' + (p.includes(i) ? "<i></i>" : "") + "</span>";
    return '<div class="dhalf">' + c + "</div>";
  }
  // which tile this is, whichever way round it lies, and which end comes first
  const named = (a, b) => ' data-t="' + Math.min(a, b) + "-" + Math.max(a, b) + '" data-head="' + a + '"';
  function domV(x, y) { return '<div class="domino"' + named(x, y) + ">" + half(x,false) + '<div class="dbar"></div>' + half(y,false) + "</div>"; }
  function backTile() { return '<div class="domino back">' + half(0,false) + '<div class="dbar"></div>' + half(0,false) + "</div>"; }

  // `flip` swaps the halves so the matching pip always faces its neighbour.
  function boardTileInner(e, horiz, flip) {
    const a = flip ? e[1] : e[0], b = flip ? e[0] : e[1];
    return half(a, horiz) + '<div class="dbar"></div>' + half(b, horiz);
  }

  const HW = 52, HH = 26, VW = 26, VH = 52;   // lying / standing tile size
  const GAP = 1;
  const PITCH = VH;          // runs sit exactly one tile-length apart, so a single
                             // turned tile bridges them end to end
  const INSET = (HW - VW) / 2;   // 13 — offset of a run's tile band inside its lane
  const MAXSCALE = 2.3;
  const MAX_ROWS = 4;
  /* Tiles per arm lane before it turns. 1 makes the arm zigzag on every tile
     and lie almost flat, which is not what an arm normally looks like — but the
     board area is a wide, short strip, and a straight arm is what makes the
     tiles too small to read. It is offered last and only wins when it draws
     them much bigger. */
  const ARM_FOLDS = [99, 4, 3, 2, 1];

  const bandY = (r) => r * PITCH;
  const rowY  = (r) => bandY(r) + INSET;

  /* ---------- the chain: runs sideways, folds downward ---------- */
  function placeLine(boxes, line, rows, spIdx) {
    const n = line.length;
    const per = Math.max(1, Math.ceil(n / rows));
    let r = 0, dir = 1, x = 0, noGap = false, inRow = 0, prevDbl = false;

    for (let i = 0; i < n; i++) {
      const e = line[i], dbl = e[0] === e[1];
      // Never turn on the spinner: it needs the space above and below it for
      // its arms, and a fold would steal exactly that. Turn a tile later.
      // A double is already crosswise, so a corner next to one would touch it
      // side to side instead of end to end — wait a tile and turn on the next.
      // ...and never on the last tile: nothing follows it, so a corner there is
      // just a tile lying flat at the open end.
      if (inRow >= per && r < rows - 1 && i !== spIdx && i < n - 1 && !dbl && !prevDbl) {
        const cx = dir > 0 ? x : x - VW;            // turn: stand the tile up
        boxes.push({ e, idx: i, x: cx, y: rowY(r), w: VW, h: VH, orient: "v", flip: false, row: r });
        r++; dir = -dir;
        x = dir > 0 ? cx : cx + VW; noGap = true; inRow = 0; prevDbl = false;
        continue;
      }
      inRow++; prevDbl = dbl;
      const w = dbl ? VW : HW, h = dbl ? VH : HH;
      const y = dbl ? bandY(r) : rowY(r);
      const g = noGap ? 0 : GAP; noGap = false;
      let tx;
      if (dir > 0) { tx = x + (i === 0 ? 0 : g); x = tx + w; }
      else         { tx = x - g - w;             x = tx; }
      boxes.push({ e, idx: i, x: tx, y, w, h, orient: dbl ? "v" : "h", flip: dir < 0, row: r });
    }
    return { dir, x, row: r };            // where the right-hand end continues
  }

  /* ---------- an arm: runs up or down, folds sideways ---------- */
  function placeArm(boxes, arm, cx, startEdge, dirY, per, side) {
    let lane = cx - VW / 2 - INSET;       // left edge of the current column lane
    let dir = dirY, cursor = startEdge, noGap = false, inLane = 0, prevDbl = false, justTurned = null;

    arm.forEach((e, i) => {
      const dbl = e[0] === e[1];
      const w0 = dbl ? HW : VW, h0 = dbl ? HH : VH;
      const g0 = noGap ? 0 : GAP;
      const y0 = dir < 0 ? cursor - g0 - h0 : cursor + g0;   // only to test the boundary

      /* A folded arm doubles back, and a lane running back towards the table
         would land on the chain — which is why folding used to be rejected and
         the arms simply grew until the tiles were unreadable. The return legs
         stop at the spinner's edge and turn again instead, so the arm stays in
         a band on its own side and never meets the chain. */
      const headingBack = dir === -dirY;
      const crosses = (y, h) => headingBack &&
        (dirY < 0 ? y + h > startEdge - GAP : y < startEdge + GAP);
      const wouldReachChain = crosses(y0, h0);

      /* Turn a tile EARLY rather than be forced into a bad one. If the next
         tile would run into the chain, the turn has to happen — and if that
         next tile is a double, the corner would end up flat against it, which
         reads as a broken chain. Turning here instead uses the plain tile in
         hand as the corner, which is what a player does on a real table. */
      let turnEarly = false;
      const next = arm[i + 1];
      if (next && !crosses(y0, h0)) {
        const after = dir < 0 ? y0 : y0 + h0;
        const nh = next[0] === next[1] ? HH : VH;
        const ny = dir < 0 ? after - GAP - nh : after + GAP;
        turnEarly = crosses(ny, nh);
      }

      /* Where the corner goes. A double is drawn crosswise — flat across its
         run — which is exactly how a corner is drawn, so the arm can turn ON a
         double and it reads right: the run comes down into it end to end and
         leaves sideways. What reads wrong is a plain tile laid flat straight
         AFTER a double, because then two flat tiles sit stacked and offset and
         the chain looks broken. That is the one the arm avoids.

         Avoids, not refuses. The lane running back towards the table has to
         stop before it reaches the chain, and refusing outright is what left
         the arm walking into it: every folded layout then collided, was thrown
         out, and the tall unreadable one won by default. So a forced turn is
         taken wherever it falls, and awkwardCorners() marks it — a layout that
         folds cleanly still wins if there is one. */
      const awkward = prevDbl;
      const forced = wouldReachChain || turnEarly;      // the chain is in the way
      const wantTurn = forced || (inLane >= per && i < arm.length - 1 && !awkward);
      if (per > 0 && wantTurn) {                                // turn: lay it flat
        const w = HW, h = HH;
        const x = side > 0 ? lane + INSET : lane + INSET - (HW - VW);
        const y = dir < 0 ? cursor - GAP - h : cursor + GAP;
        boxes.push({ e, x, y, w, h, orient: "h", flip: side < 0 });
        lane += side * HW;
        dir = -dir;
        cursor = dir < 0 ? y + h : y;
        // Where the corner ENDS, for the tile that follows. A standing tile
        // interlocks with the corner — narrow enough to sit beside it — but a
        // double is laid flat and just as wide, so it has to start past it.
        justTurned = { far: dir < 0 ? y : y + h };
        noGap = true; inLane = 0; prevDbl = false;
        return;
      }
      // doubles always sit crosswise to the run they're in
      const w = w0, h = h0;
      const x = dbl ? lane : lane + INSET;
      const base = (justTurned && dbl) ? justTurned.far : cursor;
      const gap = (justTurned && dbl) ? GAP : (noGap ? 0 : GAP);
      const y = dir < 0 ? base - gap - h : base + gap;
      noGap = false; justTurned = null;
      boxes.push({ e, x, y, w, h, orient: dbl ? "h" : "v", flip: dir < 0 });
      cursor = dir < 0 ? y : y + h;
      inLane++; prevDbl = dbl;
    });
    return { lane, cursor, dir };         // where this arm continues
  }

  /* An arm that leaves the spinner, turns, and then runs ALONG the table above
     or below the chain — which is what people do at a real one when it gets
     long, because that is where the room is. The board is a wide, short strip:
     a long arm folded into upright lanes can only ever be as tall as the strip,
     and it drew the whole table at a third of the size to fit.

     `per` is how many tiles lie in a run before it folds onto the next, always
     away from the chain. No turn is made on a double or beside one. */
  function placeArmAlong(boxes, arm, cx, startEdge, dirY, per, side) {
    const lane = cx - VW / 2 - INSET, n = arm.length;
    const dbl = (i) => i < n && arm[i][0] === arm[i][1];
    let i = 0, cursor = startEdge;
    // out from the spinner, until there is a plain tile to turn with
    for (; i < n; i++) {
      if (i > 0 && !dbl(i) && !dbl(i - 1)) break;
      const w = dbl(i) ? HW : VW, h = dbl(i) ? HH : VH;
      const y = dirY < 0 ? cursor - GAP - h : cursor + GAP;
      boxes.push({ e: arm[i], x: dbl(i) ? lane : lane + INSET, y, w, h,
                   orient: dbl(i) ? "h" : "v", flip: dirY < 0 });
      cursor = dirY < 0 ? y : y + h;
    }
    if (i >= n) return { lane, cursor, dir: dirY };

    let row = dirY < 0 ? cursor - GAP - HH : cursor + GAP;
    let dir = side, x = side > 0 ? lane + INSET : lane + INSET + VW, inRow = 0, gap = 0;
    for (; i < n; i++) {
      if (inRow >= per && i < n - 1 && !dbl(i) && !dbl(i - 1) && !dbl(i + 1)) {
        const tx = dir > 0 ? x : x - VW;                 // stand it up: the bridge
        boxes.push({ e: arm[i], x: tx, y: dirY > 0 ? row : row + HH - VH, w: VW, h: VH,
                     orient: "v", flip: dirY < 0 });
        row += dirY * PITCH; dir = -dir;
        x = dir > 0 ? tx : tx + VW; inRow = 0; gap = 0;
        continue;
      }
      const w = dbl(i) ? VW : HW, h = dbl(i) ? VH : HH;
      const tx = dir > 0 ? x + gap : x - gap - w;
      boxes.push({ e: arm[i], x: tx, y: dbl(i) ? row - INSET : row, w, h,
                   orient: dbl(i) ? "v" : "h", flip: dir < 0 });
      x = dir > 0 ? tx + w : tx; gap = GAP; inRow++;
    }
    return { along: true, x, row, dir };
  }

  const armBy = (boxes, arm, cx, edge, dirY, s) =>
    (s.along ? placeArmAlong : placeArm)(boxes, arm, cx, edge, dirY, s.per, s.side);

  function layChain(board, rows) {
    const line = board.line;
    if (!line.length) return null;
    const boxes = [];
    // work out the spinner first — the fold logic has to steer around it
    const spIdx = board.spinnerVal == null ? -1
      : line.findIndex((e) => e[0] === e[1] && e[0] === board.spinnerVal);
    const endRight = placeLine(boxes, line, rows, spIdx);
    const endLeft = { dir: 1, x: -GAP, row: 0 };   // row 0 always starts at x=0 going right
    const sb = spIdx < 0 ? null : boxes.find((b) => b.idx === spIdx) || null;
    if (sb) sb.spinner = true;          // the pivot tile gets its own look
    return { boxes, endLeft, endRight, sb, inside: spIdx > 0 && spIdx < line.length - 1 };
  }
  function layArm(chain, board, which, style) {
    const boxes = [];
    if (!chain.sb) return { boxes, tip: null };
    const sb = chain.sb, up = which === "top";
    const tip = armBy(boxes, board[which], sb.x + sb.w / 2, up ? sb.y : sb.y + sb.h, up ? -1 : +1, style);
    boxes.forEach((b) => { b.arm = which; });
    return { boxes, tip };
  }
  const together = (chain, top, bottom) => ({
    boxes: chain.boxes.concat(top.boxes, bottom.boxes),
    endLeft: chain.endLeft, endRight: chain.endRight, topTip: top.tip, botTip: bottom.tip,
  });

  function buildLayout(board, rows, armPer, sides) {
    const armSide = sides || { top: +1, bottom: -1 };
    const chain = layChain(board, rows);
    if (!chain) return null;
    return together(chain, layArm(chain, board, "top", { per: armPer, side: armSide.top }),
                           layArm(chain, board, "bottom", { per: armPer, side: armSide.bottom }));
  }

  /* ---------- green drop spots ---------- */
  function dropBoxes(L, sides, selDbl) {
    const drops = [];
    if (!sides || !sides.length) return drops;
    sides.forEach((side) => {
      if (side === "left" || side === "right") {
        const end = side === "left" ? { dir: -1, x: L.endLeft.x, row: L.endLeft.row } : L.endRight;
        const w = selDbl ? VW : HW, h = selDbl ? VH : HH;
        drops.push({ side, w, h,
          x: end.dir > 0 ? end.x : end.x - w,
          y: selDbl ? bandY(end.row) : rowY(end.row) });
      } else {
        const tip = side === "top" ? L.topTip : L.botTip;
        if (!tip) return;
        if (tip.along) {
          const w = selDbl ? VW : HW, h = selDbl ? VH : HH;
          drops.push({ side, w, h, x: tip.dir > 0 ? tip.x + GAP : tip.x - GAP - w,
                       y: selDbl ? tip.row - INSET : tip.row });
          return;
        }
        const w = selDbl ? HW : VW, h = selDbl ? HH : VH;
        drops.push({ side, w, h,
          x: selDbl ? tip.lane : tip.lane + INSET,
          y: tip.dir < 0 ? tip.cursor - GAP - h : tip.cursor + GAP });
      }
    });
    return drops;
  }

  function bounds(list) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    list.forEach((b) => {
      minX = Math.min(minX, b.x); minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h);
    });
    return { minX, minY, w: maxX - minX, h: maxY - minY };
  }

  // A fold combination that makes tiles sit on top of each other is unusable,
  // however big it would draw them.
  const touching = (a, b) => a.x + a.w - 1 > b.x && b.x + b.w - 1 > a.x &&
                             a.y + a.h - 1 > b.y && b.y + b.h - 1 > a.y;
  function overlapCount(boxes) {
    let n = 0;
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) if (touching(boxes[i], boxes[j])) n++;
    return n;
  }
  function overlapsBetween(as, bs) {
    let n = 0;
    for (const a of as) for (const b of bs) if (touching(a, b)) n++;
    return n;
  }

  /* A corner laid flat against a double touches it side to side rather than
     end to end, and the chain reads as broken there. The arm avoids it by
     turning a tile early, but when the chain is close and the tile before the
     double cannot itself be a corner, there is nowhere left to go. Counting
     them lets the chooser prefer a layout without — while still taking one if
     the alternative is a board of unreadable tiles. */
  function awkwardCorners(boxes) {
    const runs = [
      boxes.filter((b) => b.idx !== undefined).sort((a, b) => a.idx - b.idx),
      boxes.filter((b) => b.arm === "top"),
      boxes.filter((b) => b.arm === "bottom"),
    ];
    let n = 0;
    for (const seq of runs)
      for (let i = 1; i < seq.length; i++) {
        const a = seq[i - 1], b = seq[i];
        if (a.orient !== b.orient) continue;
        if (a.e[0] !== a.e[1] && b.e[0] !== b.e[1]) continue;    // neither is a double
        const along = a.orient === "h"
          ? Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
          : Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (along > 20) n++;
      }
    return n;
  }

  /* Two doubles of different runs standing one on the other touch, and read as
     if one had been played on the other. */
  function falseJoins(arm) {
    let n = 0;
    const two = arm.map((b, i) => ({ b, i })).filter(({ b }) => b.e[0] === b.e[1] && b.orient === "v");
    two.forEach((p, k) => two.slice(k + 1).forEach((q) => {
      const near = Math.max(p.b.y, q.b.y) - Math.min(p.b.y + p.b.h, q.b.y + q.b.h);
      if (q.i - p.i > 1 && near < 4 && Math.abs(p.b.x - q.b.x) < VW - 2) n++;
    }));
    return n;
  }

  /* Every way an arm may lie: straight out, folded into upright lanes, or
     turned to run along the table — each to either side. In order of how plain
     they look, because the earlier one wins when the tiles come out as big. */
  const ARM_STYLES = [];
  [99].concat(ARM_FOLDS.slice(1, 3)).forEach((per) => [+1, -1].forEach((side) => ARM_STYLES.push({ per, side })));
  [99, 8, 6, 4, 3, 2].forEach((per) => [+1, -1].forEach((side) => ARM_STYLES.push({ per, side, along: true })));
  ARM_FOLDS.slice(3).forEach((per) => [+1, -1].forEach((side) => ARM_STYLES.push({ per, side })));

  /* Which of the folds to draw. The two arms choose separately: one is often
     long while the other has not started.

     This is the whole rule for picking a layout and it lives here only — a
     screen, or a test, that worked it out again would quietly drift from what
     the player actually sees.

     Room is kept at every open end whether or not a tile is in the player's
     hand. It used to be made only when one was picked up, so the whole table
     shrank and shifted under the finger that had just chosen where to look.
     `before` is the fold on the screen now; it is kept unless another draws the
     tiles clearly bigger, for the same reason. */
  function chooseLayout(board, availW, availH, sides, selDbl, before) {
    let best = null;
    for (let rows = 1; rows <= MAX_ROWS; rows++) {
      const chain = layChain(board, rows);
      if (!chain) return null;
      const open = ["left", "right"];
      if (chain.sb && (chain.inside || board.top.length || board.bottom.length)) open.push("top", "bottom");
      const own = overlapCount(chain.boxes) * 100;
      const arms = (which) => {
        const long = board[which].length;
        return ARM_STYLES.filter((st, i) => i === 0 || long > 1 || (long && !st.along && st.per > 1))
          .map((st) => {
            const a = layArm(chain, board, which, st);
            a.style = ARM_STYLES.indexOf(st);
            a.joins = falseJoins(a.boxes);
            a.bad = overlapCount(a.boxes) + overlapsBetween(a.boxes, chain.boxes);
            return a;
          })
          .sort((a, b) => a.bad - b.bad || a.style - b.style)
          .filter((a, i, all) => a.bad === all[0].bad);     // the clean ones, if there are any
      };
      const tops = arms("top"), bottoms = arms("bottom");
      for (const top of tops) for (const bottom of bottoms) {
        const L = together(chain, top, bottom);
        const spots = dropBoxes(L, open, false), wide = dropBoxes(L, open, true);
        const bb = bounds(L.boxes.concat(spots, wide));
        const scale = Math.min(MAXSCALE, availW / bb.w, availH / bb.h);
        const key = rows + "/" + top.style + "/" + bottom.style;
        const keep = before === key ? 1.12 : 1;
        // cannot beat what we have, whatever else is wrong with it
        if (best && scale * keep <= best.rank) continue;
        /* Tiles on top of each other are disqualifying. An awkward corner, or
           an open end with no room to play at, is a real cost measured in tile
           size: a tighter fold has to earn it — but it must never be worth
           drawing the whole table too small to read, which it once was. */
        const over = (own ? own : 0) + (top.bad + bottom.bad + overlapsBetween(top.boxes, bottom.boxes)) * 100;
        const cost = awkwardCorners(L.boxes) * 0.1 + (top.joins + bottom.joins) * 0.1 + overlapsBetween(spots, L.boxes) * 0.12
                   + (top.style + bottom.style) * 0.002;
        const rank = scale * keep * Math.max(0.2, 1 - cost) - over;
        if (!best || rank > best.rank + 0.001)
          best = { L, bb, scale, rank, key, all: L.boxes.concat(dropBoxes(L, sides, selDbl)) };
      }
      if (rows >= board.line.length) break;
    }
    return best;
  }

  function renderBoard(boardEl, board, selTile, sides, onDrop) {
    const sel = selTile || null;
    const selDbl = sel ? sel[0] === sel[1] : false;

    if (!board.line.length) {
      if (!sel) { boardEl.innerHTML = '<div class="empty">დაფა ცარიელია</div>'; return; }
      const w = selDbl ? VW : HW, h = selDbl ? VH : HH;
      boardEl.innerHTML = '<div class="bwrap" style="width:'+w+'px;height:'+h+'px;transform:scale(2);">'
        + '<div class="drop" data-side="open" style="left:0;top:0;width:'+w+'px;height:'+h+'px;"></div></div>';
      bind(boardEl, onDrop); return;
    }

    // inside the rim: the box as it is on the page is wider than the cloth
    const availW = Math.max(40, boardEl.clientWidth - 18), availH = Math.max(40, boardEl.clientHeight - 20);

    const best = chooseLayout(board, availW, availH, sides, selDbl, boardEl._fold);
    if (!best) return;
    boardEl._fold = best.key;

    const { bb, scale, all } = best;
    let html = "";
    all.forEach((b) => {
      if (b.side) {
        html += '<div class="drop" data-side="'+b.side+'" style="left:'+(b.x-bb.minX)+'px;top:'+(b.y-bb.minY)
             + 'px;width:'+b.w+'px;height:'+b.h+'px;"></div>';
      } else {
        // tag every tile so a screen can find the one that was just played
        const tag = b.arm ? ' data-arm="'+b.arm+'"' : ' data-idx="'+b.idx+'"';
        html += '<div class="bt '+(b.orient==="h"?"btH":"btV")+(b.spinner?" spinner":"")+'"'+tag
             + named(b.flip ? b.e[1] : b.e[0], b.flip ? b.e[0] : b.e[1])
             // nearer the player is in front: a tile covers the edge of the one behind it
             + ' style="left:'+(b.x-bb.minX)+'px;top:'+(b.y-bb.minY)+'px;z-index:'+(1+Math.round((b.y-bb.minY)/13))+'">'
             + boardTileInner(b.e, b.orient==="h", b.flip) + "</div>";
      }
    });
    boardEl.innerHTML = '<div class="bwrap" style="width:'+bb.w+'px;height:'+bb.h+'px;transform:scale('+scale+');">'+html+"</div>";
    bind(boardEl, onDrop);
  }

  function bind(boardEl, onDrop) {
    if (!onDrop) return;
    boardEl.querySelectorAll(".drop").forEach((d) => { d.onclick = () => onDrop(d.dataset.side); });
  }

  // Make the tile that was just played drop onto the table.
  function flashPlaced(boardEl, board, side) {
    if (!side) return;
    if (side === "top" || side === "bottom") {
      const arm = boardEl.querySelectorAll('.bt[data-arm="' + side + '"]');
      if (arm.length) arm[arm.length - 1].classList.add("justPlaced");
      return;
    }
    const idx = (side === "right") ? board.line.length - 1 : 0;   // open/left -> 0
    const el = boardEl.querySelector('.bt[data-idx="' + idx + '"]');
    if (el) el.classList.add("justPlaced");
  }

  // Float scored points up off the table.
  function popPoints(boardEl, pts) {
    if (!pts) return;
    const el = document.createElement("div");
    el.className = "pointsPop";
    el.textContent = "+" + pts;
    boardEl.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.remove(); }, 1250);
  }

  /* What goes where, for the pieces to travel by (js/motion.js). `from` answers
     where a tile that was not on the table came from: the other player's hand,
     or the boneyard. */
  function carry(id, boardEl, handEl, from, first) {
    if (!global.Motion) return;
    const t = (el) => el.dataset.t;
    global.Motion.sync(id, {
      first, step: 55,
      parts: [
        { root: boardEl, sel: ".bt", slot: () => "table", kind: t },
        { root: handEl, sel: ".domino", slot: () => "hand", kind: t },
      ],
      origin: from,
      back: () => { const d = document.createElement("div"); d.innerHTML = backTile(); return d.firstChild; },
    });
  }

  global.Tiles = { carry, half, domV, backTile, boardTileInner, renderBoard, flashPlaced, popPoints };
})(window);
