/* =====================================================================
   The mark that stands for each game.

   One drawing per game, used in two places: large above the game's own
   heading, and small on the card that chooses it. It lived in the markup
   twice — which is how the picker ended up showing a raw 🃏 emoji beside
   three hand-drawn marks, and how დომინო's card showed two blank slabs
   while its own screen showed tiles with pips on them. A drawing that
   exists twice is a drawing that will differ twice.

   Each is a photograph of the very pieces the game is played with — the same
   models, taken from a chair at the table (tools/blender/heroes.py) — so what
   a player sees on the way in is what is lying there when they arrive, in the
   set they bought (js/theme.js picks which).

   Styles: `css/lobby.css` (.gameArt, .gMark, .hero).
   ===================================================================== */
(function (global) {
  "use strict";

  // the pictures are backgrounds, so the set a player bought can change them
  const MARKS = {
    domino: () => '<div class="gameArt" style="background-image:var(--heroDomino)"></div>',
    nardi: () => '<div class="gameArt" style="background-image:var(--heroNardi)"></div>',
    // paper is paper: the shop sells no cards
    bura: () => '<div class="gameArt" style="background-image:url(art/hero-bura.webp)"></div>',
    joker: () => '<div class="gameArt" style="background-image:url(art/hero-joker.webp)"></div>',
  };

  const html = (game) => (MARKS[game] ? MARKS[game]() : "");

  /* Fill in every placeholder on the page. Called once the scripts are in;
     a placeholder naming a game that does not exist is left empty rather
     than throwing, because a missing picture must not take a screen down. */
  function paint(root) {
    const where = (root || global.document).querySelectorAll("[data-mark]");
    for (let i = 0; i < where.length; i++) {
      where[i].innerHTML = html(where[i].getAttribute("data-mark"));
    }
  }

  global.GameMark = { html, paint, games: Object.keys(MARKS) };
})(typeof window !== "undefined" ? window : this);
