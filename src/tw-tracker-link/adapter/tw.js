// tw-tracker-link/adapter/tw.js is the ONLY TW Tracker Link module that touches the page
// (game_data, location and window.open). All untyped global access goes through this one
// cast (checkJs covers the rest).
const w = /** @type {any} */ (window);

/** What the link needs from game_data: the world code, the screen and the player's own id. */
export function game() {
  const g = w.game_data || {};
  return { world: g.world, screen: g.screen, playerId: g.player?.id };
}

/** The game page's query string (`?screen=info_player&id=…`). */
export const search = () => String(w.location?.search ?? '');

/**
 * Open the URL in a new tab. noopener: the new page gets no handle on the game tab;
 * noreferrer: it is not told which game page it came from, only the URL itself.
 * @param {string} url
 */
export function openTab(url) {
  w.open(url, '_blank', 'noopener,noreferrer');
}
