// troop-overview/adapter/tw.js — the ONLY Troop Overview module that names TribalWars
// globals and endpoints. When TW changes something, this is the one file to fix. All
// untyped global access goes through this single cast (checkJs covers the rest).
const w = /** @type {any} */ (window);

import { createQueue } from '../../shared/queue.js';
import { twAdapter } from '../../shared/tw-adapter.js';
import { withSitter } from '../../shared/urls.js';

// Every request goes through ONE throttled queue: starts >= 200 ms apart (<= 5/s). Kept on
// window so running the script again shares it: still <= 5/s.
/** @type {ReturnType<typeof createQueue>} */
const queue = (w.__ttoQueue ??= createQueue({ concurrency: 2, maxAttempts: 2, minIntervalMs: 200 }));

const base = twAdapter(w, { label: '[Troop Overview]', queue });
export const { register, storage, market, fetchText, showDialog, isMobile, toast } = base;

/** TW's own error toast, shown a bit longer than a success. @param {string} msg */
export const errorToast = (msg) => { if (w.UI && typeof w.UI.ErrorMessage === 'function') w.UI.ErrorMessage(msg, 5000); };

/** Facts about the session the script needs. group: the village group selected in the game (0 = all). */
export function env() {
  const g = base.gd();
  const villages = parseInt(g.player?.villages, 10);
  const group = parseInt(g.group_id, 10);
  return {
    world: String(g.world ?? ''),
    premium: base.premium(),
    villages: Number.isFinite(villages) ? villages : null,
    group: Number.isFinite(group) && group > 0 ? group : 0,
  };
}

// Every overview is read for the group selected in the game: the game remembers the group
// a page was last asked for, so asking for any other would change the player's selection.
const group = () => env().group;

/**
 * The premium troop overview, for the selected group. TW remembers the last type asked
 * for: `complete` is read last, so the player's own overview opens on "combined" afterwards.
 * @param {'complete' | 'away_detail' | 'support_detail'} type
 * @param {number} page  -1 = all on one page
 */
export const unitsUrl = (type, page) => `${base.linkBase()}overview_villages&mode=units&type=${type}&group=${group()}&page=${page}`;

/** The premium Production overview (population per village: farm space). @param {number} page */
export const prodUrl = (page) => `${base.linkBase()}overview_villages&mode=prod&group=${group()}&page=${page}`;

/**
 * The premium commands overview, one filter (`return` = own troops coming home).
 * @param {'return'} type @param {number} page  -1 = all on one page (at most 1000 rows)
 */
export const commandsUrl = (type, page) => `${base.linkBase()}overview_villages&mode=commands&type=${type}&group=${group()}&page=${page}`;

/** Link to an info page (player, tribe, village); `&t=` when sitting. @param {string} screen @param {number} id */
export const infoUrl = (screen, id) => withSitter(`${base.linkBase()}${screen}&id=${id}`, base.gd().player || {});

/** Link to one of your own villages' overview. @param {number} id */
export const ownVillageUrl = (id) => withSitter(`/game.php?village=${id}&screen=overview`, base.gd().player || {});

/**
 * Submit the game's own recall form once (the action read from the troop overview: it
 * carries the csrf token). Queued, NEVER retried: a POST is never sent twice. The game
 * answers a processed form with a redirect back to the overview; that redirect is NOT
 * followed (it would rebuild the whole overview, ~2 MB, just to show it). Resolves with
 * `redirected`, or the status and page when the game answered without one; never rejects
 * (no answer = status 0).
 * @param {string} action @param {Array<[string, string]>} fields
 * @returns {Promise<{ status: number, redirected: boolean, html: string }>}
 */
export function postForm(action, fields) {
  const url = withSitter(action, base.gd().player || {});
  return queue.add(() =>
    fetch(url, { method: 'POST', credentials: 'same-origin', redirect: 'manual', body: new URLSearchParams(fields) })
      .then(async (res) => (res.type === 'opaqueredirect'
        ? { status: res.status, redirected: true, html: '' }
        : { status: res.status, redirected: false, html: await res.text() }))
      .catch(() => ({ status: 0, redirected: false, html: '' })),
  { retry: false });
}
