// tw-tracker-link/core/target-url.js (PURE): which tw-tracker page matches the game screen.
// No DOM, no globals: game data and the page's query string in, one URL out. tw-tracker
// uses the game's own world codes and ids, so nothing needs to be looked up.

export const BASE = 'https://tw-tracker.net';
export const UTM = 'utm_source=quickbar';

/** Game screen -> tw-tracker path for that kind of profile, with the id from `&id=`. */
const PROFILES = new Map([
  ['info_player', 'players'],
  ['info_ally', 'tribes'],
  ['info_village', 'villages'],
]);

const WORLD = /^[a-z0-9]+$/; // en154, enc1, nlp19, ens1, zz1, …
const ID = /^[1-9]\d*$/;

/**
 * The tw-tracker URL for the screen the player is on.
 * - player / tribe / village profile -> that player / tribe / village
 * - map -> the world's map (no coordinates: tw-tracker's map state is its own)
 * - anything else, or a profile without a usable id -> the player's own page
 * @param {{ world?: unknown, screen?: unknown, playerId?: unknown }} game  from game_data
 * @param {string} search  the game page's query string (location.search)
 * @returns {string | null}  null only without a world code (not a game page)
 */
export function targetUrl(game, search) {
  const world = String(game.world ?? '');
  if (!WORLD.test(world)) return null;
  const params = new URLSearchParams(search);
  const screen = String(game.screen || params.get('screen') || '');
  const page = (/** @type {string} */ path) => `${BASE}/worlds/${world}${path}?${UTM}`;

  if (screen === 'map') return page('/map');
  const id = params.get('id') ?? '';
  const profile = PROFILES.get(screen);
  if (profile && ID.test(id)) return page(`/${profile}/${id}`);

  const own = String(game.playerId ?? '');
  return ID.test(own) ? page(`/players/${own}`) : page('');
}
