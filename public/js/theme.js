/* =====================================================================
   The look a player bought.

   The server decides what they own; this only paints it. The choice is kept on
   the device as well so the table is already the right colour when a screen
   opens, before the server has answered — otherwise every game would start in
   the default green and change under the player a moment later.
   ===================================================================== */
(function (global) {
  "use strict";

  const KEY = "dominoLook";
  const P = global.Progress;

  function saved() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null") || {}; }
    catch (e) { return {}; }
  }

  // Writes the item's colours onto the page as CSS variables. Everything else
  // is already built from those, so one assignment repaints every screen.
  function apply(look) {
    if (!P) return;
    const use = { ...P.DEFAULT_LOOK, ...(look || {}) };
    for (const kind of Object.keys(P.DEFAULT_LOOK)) {
      const item = P.shopById[use[kind]] || P.shopById[P.DEFAULT_LOOK[kind]];
      if (!item || !item.vars) continue;
      for (const [name, value] of Object.entries(item.vars))
        document.documentElement.style.setProperty(name, value);
      dress(kind, item.id.split("-")[1]);
    }
  }

  /* The colours are only half of a set: the pieces are photographs of models
     (tools/blender/), one per skin, so the skin is also which pictures to use.
     The addresses are absolute because a url() held in a custom property is
     resolved against whichever stylesheet happens to read it. */
  function dress(kind, skin) {
    const root = document.documentElement.style;
    const art = (n) => 'url("' + new URL("art/" + n + ".webp", document.baseURI).href + '")';
    if (kind === "tiles") {
      for (const o of ["h", "v", "sh", "sv"]) root.setProperty("--tile-" + o, art("tile-" + skin + "-" + o));
      root.setProperty("--pipImg", art("pip-" + skin));
      root.setProperty("--diceImg", art("dice-" + skin));
      root.setProperty("--heroDomino", art("hero-domino-" + skin));
      root.setProperty("--heroNardi", art("hero-nardi-" + skin));
      // black in shadow is gone altogether: that set is dimmed by less
      root.setProperty("--dimB", skin === "obsidian" ? ".84" : ".70");
    } else root.setProperty("--rim", art("rim-" + skin));
  }

  function remember(look) {
    if (!look) return;
    localStorage.setItem(KEY, JSON.stringify(look));
    apply(look);
  }

  apply(saved());        // paint immediately, before anything is asked of the server

  global.Look = { apply, remember, saved };
})(window);
