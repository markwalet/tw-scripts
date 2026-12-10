// shared/tw-adapter.js — the TW plumbing every script's adapter needs: ScriptAPI
// registration, storage, market, the throttled GET and TW's native dialog. NOT pure: it
// touches TW, but only through the `w` (window) and queue each script's own adapter/tw.js
// hands in. That keeps the one untyped `window` cast per script in its adapter, and each
// script's queue (and its spacing) visible there.

import { withSitter } from './urls.js';

/**
 * @param {any} w  the script adapter's `window` cast
 * @param {{ label: string, queue: ReturnType<typeof import('./queue.js').createQueue> }} opts
 *   label: console prefix, e.g. "[Noble Package Planner]"
 */
export function twAdapter(w, { label, queue }) {
  const gd = () => w.game_data || {};

  /** Register with TW's ScriptAPI; optional, so a throw (empty field when hosted) never stops us. */
  function register(/** @type {string} */ name, /** @type {unknown} */ version, /** @type {string} */ author, /** @type {string} */ email) {
    try {
      w.ScriptAPI?.register?.(name, version, author, email);
    } catch (err) {
      console.warn(`${label} ScriptAPI.register:`, err);
    }
  }

  /** Browser storage (blocked storage -> nothing kept, no crash). */
  function storage() {
    try {
      return /** @type {Storage} */ (w.localStorage);
    } catch {
      return { getItem: () => null, setItem() {} };
    }
  }

  /** GET a same-origin URL as text, through the throttled queue (`&t=` added when sitting). @param {string} url */
  function fetchText(url) {
    url = withSitter(url, gd().player || {});
    return queue.add(() =>
      fetch(url, { credentials: 'same-origin' }).then((res) => {
        if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
        return res.text();
      }),
    );
  }

  /**
   * Show `host` in TW's native dialog. Dialog.show only accepts a string, a jQuery object
   * or a 1-arg function (Dialog.isContentValid), so wrap the node in $(…). Call ONCE;
   * later renders replace host's children (re-showing closes and fades in again).
   * @param {string} id @param {HTMLElement} host @param {() => void} onClose
   */
  function showDialog(id, host, onClose) {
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

  return {
    gd,
    register,
    storage,
    fetchText,
    showDialog,
    /** Market/language code, e.g. "en" — the only language signal TW exposes. */
    market: () => String(w.game_data?.market ?? 'en'),
    /** True on TW's mobile site. */
    isMobile: () => (gd().device ? gd().device !== 'desktop' : !!document.getElementById('mobileHeader')),
    /** Short in-game toast, if TW's UI helper exists. @param {string} msg */
    toast(/** @type {string} */ msg) {
      if (w.UI && typeof w.UI.SuccessMessage === 'function') w.UI.SuccessMessage(msg, 1500);
    },
    /**
     * TW's own tooltips for the `title`s under `root` that have none yet (UI.ToolTip, as the
     * game does for its own page; "Header :: text" shows a bold header). It takes the title
     * over (removes the attribute), so a later call skips what it already did. TW leaves it
     * out on mobile; without it the browser's title shows. @param {HTMLElement} root
     */
    tooltips(/** @type {HTMLElement} */ root) {
      if (!w.UI || typeof w.UI.ToolTip !== 'function' || !w.jQuery) return;
      try {
        w.UI.ToolTip(w.jQuery(root).find('[title]'));
      } catch (err) {
        console.warn(`${label} tooltips:`, err);
      }
    },
    /** `/game.php?…&screen=` (with the current village), the base of every game URL. */
    linkBase: () => String(gd().link_base_pure ?? '/game.php?screen='),
    /** Both are set on a premium account (verified on enc1): prefer the feature flag. */
    premium: () => (gd().features?.Premium ? gd().features.Premium.active === true : w.premium === true),
  };
}
