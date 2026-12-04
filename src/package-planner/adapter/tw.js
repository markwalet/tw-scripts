// package-planner/adapter/tw.js — the ONLY planner module that names TribalWars globals,
// TW-owned DOM/HTML and endpoints (DESIGN-package-planner.md §3). When TW changes
// something, this is the one file to fix.
//
// All untyped global access is funneled through this single cast, so the rest of the
// planner stays type-checked (checkJs) without a .d.ts file.
const w = /** @type {any} */ (window);

import { createQueue } from '../../shared/queue.js';
import { outcome } from '../core/send.js';
import { withSitter } from '../core/urls.js';

/**
 * Register with TW's ScriptAPI. A no-op if unavailable; TW throws on an empty field when the
 * script is hosted (ScriptAPI.url set) — registering is optional, so that never stops us.
 */
export function register(name, version, author, email) {
  try {
    w.ScriptAPI?.register?.(name, version, author, email);
  } catch (err) {
    console.warn('[Noble Package Planner] ScriptAPI.register:', err);
  }
}

/** Browser storage for the settings store (blocked storage -> nothing kept, no crash). */
export function storage() {
  try {
    return /** @type {Storage} */ (w.localStorage);
  } catch {
    return { getItem: () => null, setItem() {} };
  }
}

/** Market/language code, e.g. "en" — the only language signal TW exposes. */
export const market = () => String(w.game_data?.market ?? 'en');

const gd = () => w.game_data || {};

/** Facts about the session the planner needs. */
export function env() {
  const g = gd();
  const villages = parseInt(g.player?.villages, 10);
  return {
    world: String(g.world ?? ''),
    market: market(),
    device: String(g.device ?? ''),
    version: String(g.majorVersion ?? ''),
    // Both are set on a premium account (verified on enc1): prefer the feature flag.
    premium: g.features?.Premium ? g.features.Premium.active === true : w.premium === true,
    sitting: parseInt(g.player?.sitter, 10) > 0,
    villages: Number.isFinite(villages) ? villages : null,
  };
}

// Every request goes through ONE throttled queue: starts >= 200 ms apart (<= 5/s). Kept on
// window so running the script again (a second quickbar click) shares it: still <= 5/s.
/** @type {ReturnType<typeof createQueue>} */
const queue = (w.__nppQueue ??= createQueue({ concurrency: 2, maxAttempts: 2, minIntervalMs: 200 }));

/** GET a same-origin URL as text, through the throttled queue (`&t=` added when sitting). @param {string} url */
export function fetchText(url) {
  url = withSitter(url, gd().player || {});
  return queue.add(() =>
    fetch(url, { credentials: 'same-origin' }).then((res) => {
      if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
      return res.text();
    }),
  );
}

/**
 * POST one market action through TW's own request helper (adds the csrf token, `&t=` when
 * sitting, and shows the game's error/captcha). Resolves once with how it ended; never
 * rejects, and is queued with retry off: a POST is never sent twice. TW calls no callback
 * on HTTP 429/503: a watchdog turns "no answer" into a failure. TribalWars.post throwing
 * (TW changed) ends it as 'unavailable'.
 * @param {'call' | 'map_send'} action
 * @param {number} village  target for 'call', source for 'map_send'
 * @param {Record<string, number>} data
 * @returns {Promise<import('../core/send.js').Outcome>}
 */
export function postMarket(action, village, data, timeoutMs = 10000) {
  return queue.add(() => new Promise((resolve) => {
    let timer = 0;
    const end = (/** @type {Parameters<typeof outcome>} */ ...r) => { clearTimeout(timer); resolve(outcome(...r)); };
    if (!w.TribalWars || typeof w.TribalWars.post !== 'function') return end('unavailable');
    timer = setTimeout(() => end('timeout'), timeoutMs);
    try {
      w.TribalWars.post('market', { ajaxaction: action, village }, data,
        (/** @type {unknown} */ r) => end('success', r), (/** @type {unknown} */ e) => end('error', e));
    } catch (err) {
      console.error('[Noble Package Planner] TribalWars.post:', err);
      end('unavailable');
    }
  }), { retry: false });
}

/**
 * URL of a premium village overview (`&t=` is added by fetchText). TW remembers the
 * last group asked for, so the planner's last fetches are always group 0 (all).
 * @param {'prod' | 'buildings' | 'trader'} mode  trader = incoming transports (type=inc)
 * @param {number} page  -1 = all on one page
 */
export const overviewUrl = (mode, page, group = 0) =>
  `${String(gd().link_base_pure ?? '/game.php?screen=')}overview_villages&mode=${mode}${mode === 'trader' ? '&type=inc' : ''}&group=${group}&page=${page}`;

/** Account Manager › Construction, all villages on one page (build mode, §10). */
export const amVillagesUrl = () => `${String(gd().link_base_pure ?? '/game.php?screen=')}am_village&group=0&page=-1`;

/** One Account Manager template: its steps and farm setting. @param {number} id */
export const amTemplateUrl = (id) => `${String(gd().link_base_pure ?? '/game.php?screen=')}am_village&mode=queue&template=${id}`;

/** The academy page of a village that has one (price of the next noble, stored packages). @param {number} village */
export const academyUrl = (village) => `/game.php?village=${village}&screen=snob`;

/** Link to Academy › Store (the mass-store sub-tab). */
export const academyStoreUrl = () => withSitter(`${String(gd().link_base_pure ?? '/game.php?screen=')}snob&mode=reserve`, gd().player || {});

const CONFIG_TTL_MS = 24 * 3600 * 1000;

/**
 * A public config XML, cached per world for a day. `cached` = read from the cache: the
 * caller stores only a fresh fetch (and only after it parsed fine, see `cacheXml`), so the
 * day counts from the fetch and the cache does expire.
 * @param {string} key  storage suffix @param {string} url
 * @returns {Promise<{ xml: string, cached: boolean }>}
 */
async function cachedXml(key, url) {
  try {
    const cached = JSON.parse(storage().getItem(`${gd().world}${key}`) || 'null');
    if (cached && Date.now() - cached.at < CONFIG_TTL_MS && typeof cached.xml === 'string') return { xml: cached.xml, cached: true };
  } catch {
    /* no cache */
  }
  return { xml: await fetchText(url), cached: false };
}

/** @param {string} key @param {string} xml  a freshly fetched config */
function cacheXml(key, xml) {
  try {
    storage().setItem(`${gd().world}${key}`, JSON.stringify({ at: Date.now(), xml }));
  } catch {
    /* storage full/blocked: just refetch next time */
  }
}

/** The public world config. */
export const worldConfigXml = () => cachedXml('pp_config', '/interface.php?func=get_config');
/** @param {string} xml */
export const cacheWorldConfig = (xml) => cacheXml('pp_config', xml);

/** The public building config (costs, build times, population; build mode). */
export const buildingInfoXml = () => cachedXml('pp_buildinfo', '/interface.php?func=get_building_info');
/** @param {string} xml */
export const cacheBuildingInfo = (xml) => cacheXml('pp_buildinfo', xml);

/**
 * Show `host` in TW's native dialog. Dialog.show only accepts a string, a jQuery object
 * or a 1-arg function (Dialog.isContentValid), so wrap the node in $(…). Call ONCE;
 * later renders replace host's children (re-showing closes and fades in again).
 * @param {string} id
 * @param {HTMLElement} host
 * @param {() => void} onClose
 */
export function showDialog(id, host, onClose) {
  if (w.Dialog && typeof w.Dialog.show === 'function' && w.jQuery) {
    w.Dialog.show(id, w.jQuery(host), onClose);
    return;
  }
  // Outside the game (or TW changed): a plain overlay so the result is still visible.
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:99999;display:flex;align-items:center;justify-content:center';
  const box = document.createElement('div');
  box.style.cssText = 'background:#f4e4bc;border:2px solid #7d5a29;padding:12px;max-height:90vh;overflow:auto';
  box.appendChild(host);
  overlay.appendChild(box);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      overlay.remove();
      onClose();
    }
  });
  document.body.appendChild(overlay);
}

/** True on TW's mobile site. */
export const isMobile = () => gd().device ? gd().device !== 'desktop' : !!document.getElementById('mobileHeader');

/**
 * The server clock now, seconds after midnight (TW's #serverTime "10:45:49"): build mode
 * turns the queue's end ("today at 13:09") into time left. null when not on the page.
 */
export function serverClock() {
  const m = /(\d{1,2}):(\d{2}):(\d{2})/.exec(document.getElementById('serverTime')?.textContent ?? '');
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null;
}

/** Short in-game toast, if TW's UI helper exists. @param {string} msg */
export function toast(msg) {
  if (w.UI && typeof w.UI.SuccessMessage === 'function') w.UI.SuccessMessage(msg, 1500);
}
