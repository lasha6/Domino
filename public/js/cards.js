/* =====================================================================
   The deck, for every card game.

   One picture holds all of it (art/cards.webp, drawn by tools/cards.html): a
   row per suit, a column per rank, and at the end the bare suits, the two
   jokers and the back. A card is a window onto its own cell, so there is
   nothing to draw at any size and an ათიანი looks the same in ბურა, where it
   beats a king, as in ჯოკერი, where it does not. That is also why a card is
   found here by the NAME of its rank and never by its number: the two games
   number the same nine ranks in two different orders.

   The name is written on the element for anybody listening rather than
   looking — there is no text on the card for a screen reader to find.
   ===================================================================== */
(function (global) {
  "use strict";

  const COL = { 6: 0, 7: 1, 8: 2, 9: 3, 10: 4, J: 5, Q: 6, K: 7, A: 8 };
  const BARE = 9, ODD = 10;                       // the last two columns

  function cell(cls, col, row, label) {
    const d = document.createElement("div");
    d.className = "card " + cls;
    d.style.setProperty("--cx", col * 10 + "%");
    d.style.setProperty("--cy", row * 100 / 3 + "%");
    if (label) { d.setAttribute("role", "img"); d.setAttribute("aria-label", label); }
    return d;
  }

  /* `game` is the engine: it knows its own order of ranks and whether there
     are jokers in the deck. */
  function deck(game) {
    const red = (s) => (s === 1 || s === 2 ? "red" : "black");
    const joker = (c) => !!(game.isJoker && game.isJoker(c));
    function cardEl(card, opts) {
      const o = opts || {};
      const cls = (joker(card) ? "jokerCard" : red(card[0]))
        + (o.small ? " small" : "") + (o.sel ? " sel" : "") + (o.dim ? " dim" : "");
      const d = joker(card) ? cell(cls, ODD, card[1], "ჯოკერი")
        : cell(cls, COL[game.RANKS[card[1]]], card[0], game.RANKS[card[1]] + game.SUITS[card[0]]);
      d.dataset.c = card[0] + "." + card[1];
      return d;
    }
    /* A card with only its suit on it: a SIGN, not a card. It stands for the
       trump once the card itself has gone into somebody's hand. */
    function suitEl(suit, small) {
      return cell("suitOnly " + red(suit) + (small ? " small" : ""), BARE, suit, game.SUITS[suit]);
    }
    return { cardEl, suitEl, backEl };
  }
  function backEl(small) { return cell("back" + (small ? " small" : ""), ODD, 2); }

  /* The cards travel (js/motion.js): out of the pack into a hand, out of a hand
     onto the table, and off the table to whoever took them.

       at.hand, at.trick, at.trump   where each of them is drawn
       at.pack                       the pack, or where it would be
       at.whose(el)                  the seat a card in the trick was played from
       at.winner()                   the seat the trick goes to                 */
  function carry(id, at) {
    if (!global.Motion) return;
    const kind = (el) => el.dataset.c || null;
    const rect = (el) => {
      if (!el) return null;
      const r = global.Motion.box(el);
      if (!r.width || !r.height) return null;
      // a card's shape in the middle of whatever stands for the seat
      const h = Math.min(66, Math.max(26, r.height)), w = h / 1.5;
      return { left: r.left + r.width / 2 - w / 2, top: r.top + r.height / 2 - h / 2, width: w, height: h };
    };
    const S = global.Sound;
    global.Motion.sync(id, {
      first: true, step: 70, back: () => backEl(), still: at.still,
      parts: [
        { root: at.hand, sel: ".card", slot: () => "hand", kind },
        { root: at.trick, sel: ".card", slot: () => "trick", kind, glide: false },
        { root: at.trump, sel: ".card.turned", slot: () => "trump", kind, glide: false },
      ],
      origin: (k, slot, el) => slot === "trick" ? { rect: rect(at.whose && at.whose(el)), flip: true }
        : { rect: rect(at.pack), flip: slot === "hand" },
      // only a trick is ever collected; anything else that goes just goes
      leave: (k, slot) => slot === "trick" && at.winner ? rect(at.winner()) || undefined : undefined,
      onFly: (slot, wait) => { if (slot === "hand" && S) setTimeout(() => S.play("deal"), wait); },
    });
  }

  global.Cards = { deck, backEl, carry, COL, red: (suit) => suit === 1 || suit === 2 };
})(window);
