// core/settings.js — timetool2's per-world settings schema (§8). The load/save/migrate/
// export/import plumbing is the shared store (shared/settings-store.js); this file only
// holds the schema: defaults + how older stored shapes map onto the current one.

import { createSettingsStore } from '../shared/settings-store.js';

/**
 * @typedef {Object} Settings
 * @property {number} version
 * @property {{ waiting:string, ready:string, idle:string }} colors
 * @property {{ enabled:boolean, volume:number }} cues
 * @property {boolean} tabTitle
 * @property {'auto'|'nl'|'en'|'de'} language
 * @property {boolean} remember
 * @property {number|null} rememberedArrival  epoch ms kept by `remember` for the next
 *   confirm screen; dropped once it has passed
 */

const store = createSettingsStore({
  name: 'timetool2settings', // key `${world}timetool2settings` — unchanged, keeps stored data
  version: 2,
  defaults: () => ({
    // idle (no arrival set) is grey: green means "click now".
    colors: { waiting: '#ff9933', ready: 'green', idle: '#9a9a9a' },
    // Single cue toggle: on → countdown beeps (always background-capable). volume 0..1.
    // Beeps and the tab-title countdown are alerts: OFF until the player switches them on.
    cues: { enabled: false, volume: 0.5 },
    tabTitle: false,
    /** @type {'auto'|'nl'|'en'|'de'} */
    language: 'auto',
    remember: false,
    /** @type {number|null} */
    rememberedArrival: null,
  }),
  // v0 (original timetool) had no version and only snipe/remember keys — start clean
  // but preserve `remember` if present. Deep-merge known groups defensively.
  // v1 (never released) stored its defaults as on: v2 starts beeps and tab title off.
  migrate: (raw, base) => {
    const rawCues = raw.cues || {};
    const v1 = !(raw.version >= 2);
    const arrival = Number(raw.rememberedArrival);
    return {
      ...base,
      ...raw,
      colors: { ...base.colors, ...(raw.colors || {}), ...(v1 ? { idle: base.colors.idle } : {}) },
      // Normalize cues to the current {enabled, volume} shape. Before v2 (incl. the dev-only
      // `master` flag) the stored on/off was a default, never a choice: back to off.
      cues: {
        enabled: v1 || typeof rawCues.enabled !== 'boolean' ? base.cues.enabled : rawCues.enabled,
        volume: typeof rawCues.volume === 'number' ? rawCues.volume : base.cues.volume,
      },
      tabTitle: v1 || typeof raw.tabTitle !== 'boolean' ? base.tabTitle : raw.tabTitle,
      remember: typeof raw.remember === 'boolean' ? raw.remember : base.remember,
      rememberedArrival: Number.isFinite(arrival) && arrival > 0 ? arrival : null,
    };
  },
});

export const { defaults, migrate, load, save, exportJSON, importJSON } = store;

/**
 * `remember`: the arrival kept on an earlier confirm screen while it is still to come, else
 * null (one that has passed is of no use: the caller drops it).
 * @param {Pick<Settings, 'remember'|'rememberedArrival'>} settings
 * @param {number} nowMs
 * @returns {number|null}
 */
export function keptArrival({ remember, rememberedArrival }, nowMs) {
  return remember && rememberedArrival != null && rememberedArrival > nowMs ? rememberedArrival : null;
}
