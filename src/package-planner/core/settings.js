// @ts-check
// package-planner/core/settings.js — the per-world settings of the three planner scripts
// (DESIGN-package-planner.md §6): schema + migration on the shared store (one store per
// script), the solver options they become, the form's rows per script and its parsing.
// Pure (storage is injected). The warehouse buffer (2%) and counting a target's production
// are not settings: every script always uses them.

import { createSettingsStore } from '../../shared/settings-store.js';
import { fill } from './i18n.js';
import { fmt, hm, hms } from './plan-view.js';
import { RES } from './world-config.js';

/**
 * @typedef {{
 *   maxTravelSeconds: number | null,   null = no limit
 *   reserve: [number, number, number], wood, clay, iron kept in every sender
 *   keepMerchants: number,
 *   nobles: number | null,             collect for this many new nobles; null = as many packages as possible
 *   senderGroup: number,               village group id, 0 = all
 *   receiverGroup: number,
 *   groups: Array<[number, string]>,   the player's groups (id, name) as last read from an overview
 *   formOpen: boolean,                 the settings form unfolded (folded until the player opens it; remembered)
 *   mode: Mode,                        the script these settings belong to (not stored: set by
 *                                      its entry); build = the Account Manager's next steps (§10),
 *                                      balance = no warehouse full before the next run (§11)
 *   targetSeconds: number | null,      the script's own time, first row of its form (build: building
 *                                      time to cover, balance: the next run); packages: none
 * }} Settings
 */

/** @typedef {'packages' | 'build' | 'balance'} Mode */

/** @returns {Settings} */
const defaults = () => ({ maxTravelSeconds: null, reserve: [0, 0, 0], keepMerchants: 0, nobles: null, senderGroup: 0, receiverGroup: 0, groups: [], formOpen: false, mode: 'packages', targetSeconds: null });

/** A non-negative finite number, else the fallback. @param {unknown} v @param {number} fallback */
const amount = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);

/** A village group id, 0 (all) when not one. @param {any} v @returns {number} */
const groupId = (v) => (Number.isInteger(v) && v > 0 ? v : 0);

/**
 * Any stored (or imported) object -> valid v1 settings: valid fields are kept, broken or
 * missing ones get their default, fields no longer used (bufferPct, countProduction) are
 * dropped. Later versions add their fields here (#10 groups) and keep reading the old ones.
 * @param {any} raw @param {Settings} base
 * @returns {Settings}
 */
function migrate(raw, base) {
  const max = amount(raw.maxTravelSeconds, 0);
  const reserve = Array.isArray(raw.reserve) ? raw.reserve : [];
  return {
    ...base,
    maxTravelSeconds: max > 0 ? max : null,
    reserve: /** @type {Settings['reserve']} */ (base.reserve.map((d, k) => Math.floor(amount(reserve[k], d)))),
    keepMerchants: Math.floor(amount(raw.keepMerchants, base.keepMerchants)),
    nobles: Math.floor(amount(raw.nobles, 0)) || null,
    senderGroup: groupId(raw.senderGroup),
    receiverGroup: groupId(raw.receiverGroup),
    groups: Array.isArray(raw.groups) ? raw.groups.filter((g) => groupId(g?.[0]) && typeof g[1] == 'string') : [],
    formOpen: typeof raw.formOpen === 'boolean' ? raw.formOpen : base.formOpen,
    targetSeconds: base.targetSeconds != null && amount(raw.targetSeconds, 0) > 0 ? raw.targetSeconds : base.targetSeconds,
  };
}

/**
 * Each script keeps its own settings (per world). The Noble Package Planner keeps the key
 * it was approved with (`<world>pp_settings`), so its players keep theirs.
 * @type {Record<Mode, string>}
 */
/**
 * @param {Mode} mode @param {number | null} [targetSeconds]  the script's own time by default
 *   (build 1:00, balance 8:00); packages has none
 */
export const storeFor = (mode, targetSeconds = null) => createSettingsStore({
  name: mode === 'packages' ? 'pp_settings' : `pp_${mode}_settings`,
  version: 1,
  defaults: () => ({ ...defaults(), mode, targetSeconds }),
  migrate: (raw, base) => ({ ...migrate(raw, base), mode }),
});

/** The Noble Package Planner's store. */
export const settingsStore = storeFor('packages');

/** Room kept free in a receiving warehouse (%): what arrives plus what the village makes
 *  during the trip must fit. Was a setting until 2026-12-10; nobody needs to tune it. */
export const BUFFER_PCT = 2;

/** Package mode's travel cap when none is set. Packages vs cap on a real 236-village account
 *  (2026-12-08): 15 min 44, 30 min 85, 60 min 111, none 115 (last arrival 1:30). */
export const PACKAGE_TRAVEL_SECONDS = 15 * 60;

/**
 * Max travel time when none is set (the form shows it as the placeholder): build mode caps
 * trips at its target (a step is due within that time, a later delivery leaves the village
 * waiting), packages at 0:15 (the player's choice: quick arrivals; a longer time gives
 * more), balance has none (null).
 * @param {Settings} s @returns {number | null}
 */
export const defaultTravelSeconds = (s) => (s.mode === 'build' ? s.targetSeconds : s.mode === 'packages' ? PACKAGE_TRAVEL_SECONDS : null);

/** Max travel time: the setting, else the script's default. @param {Settings} s */
const travelCap = (s) => s.maxTravelSeconds ?? defaultTravelSeconds(s);

/**
 * The solver options these settings set (merged over the ones from the world config).
 * @param {Settings} s @param {number} [maxPackages]  noble target: packages still missing
 */
export const solverOptions = (s, maxPackages = Infinity) => ({
  maxPackages,
  // The script's own time (build: building time to cover); balance hands it on as its horizon.
  ...(s.targetSeconds != null ? { targetSeconds: s.targetSeconds } : {}),
  maxTravelSeconds: travelCap(s) ?? Infinity,
  reserve: /** @type {Settings['reserve']} */ ([...s.reserve]),
  keepMerchants: s.keepMerchants,
  bufferPct: BUFFER_PCT,
  // A target's own production until its last arrival counts (was a setting until 2026-12-10).
  countProduction: true,
});

/** @typedef {{ target: string, maxTravel: string, wood: string, stone: string, iron: string, keepMerchants: string, nobles: string, senderGroup: string, receiverGroup: string }} FormFields */

/**
 * The form's rows, top to bottom: the script's own time first when it has one (build: the
 * building time, balance: the next run), then the ones all three share (travel time; the
 * villages: sender → receiver group; what stays home: reserve and merchants); the noble
 * target (packages only) last.
 * @param {Settings} s @returns {Array<'target' | 'maxTravel' | 'villages' | 'keepHome' | 'nobles'>}
 */
export const formRows = (s) => [
  ...(s.targetSeconds != null ? /** @type {const} */ (['target']) : []),
  .../** @type {const} */ (['maxTravel', 'villages', 'keepHome']),
  ...(s.mode === 'packages' ? /** @type {const} */ (['nobles']) : []),
];

/** "3:00" -> 10800 s; "" -> null; h, h:mm or h:mm:ss; anything else -> undefined. @param {string} v */
function parseDuration(v) {
  if (!v) return null;
  const m = /^(\d+)(?::([0-5]\d))?(?::([0-5]\d))?$/.exec(v);
  if (!m) return undefined;
  const seconds = +m[1] * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0);
  return seconds > 0 ? seconds : null;
}

/** "10.000" -> 10000 (dots, commas and spaces as thousands separators); "" -> 0. @param {string} v */
function parseCount(v) {
  const digits = v.replace(/[.,\s]/g, '');
  return digits === '' ? 0 : /^\d+$/.test(digits) ? +digits : undefined;
}

/**
 * The edit form's inputs -> settings. A field that does not parse keeps its current value
 * and is listed in `invalid` (the popup marks it).
 * @template {Settings} S
 * @param {FormFields} f @param {S} current
 * @returns {{ settings: S, invalid: (keyof FormFields)[] }}
 */
export function readForm(f, current) {
  /** @type {(keyof FormFields)[]} */
  const invalid = [];
  /** @template T @param {keyof FormFields} key @param {T | undefined} v @param {T} keep @returns {T} */
  const take = (key, v, keep) => {
    if (v !== undefined) return v;
    invalid.push(key);
    return keep;
  };
  const maxTravelSeconds = take('maxTravel', parseDuration(f.maxTravel.trim()), current.maxTravelSeconds);
  const reserve = RES.map((k, i) => take(k, parseCount(f[k].trim()), current.reserve[i]));
  const keepMerchants = take('keepMerchants', parseCount(f.keepMerchants.trim()), current.keepMerchants);
  const nobles = take('nobles', parseCount(f.nobles.trim()), current.nobles) || null;
  // The script's own time is required (empty is not valid); packages has none.
  const targetSeconds = current.targetSeconds == null ? null : take('target', parseDuration(f.target.trim()) ?? undefined, current.targetSeconds);
  return {
    settings: { ...current, targetSeconds, maxTravelSeconds, reserve: /** @type {Settings['reserve']} */ (reserve), keepMerchants, nobles, senderGroup: +f.senderGroup || 0, receiverGroup: +f.receiverGroup || 0 },
    invalid,
  };
}

/** Seconds -> the form's h:mm (h:mm:ss when it has seconds). @param {number} s */
export const duration = (s) => (s % 60 ? hms(s) : hm(s));

/** @param {Settings} s @returns {FormFields} */
export const formFields = (s) => ({
  target: s.targetSeconds == null ? '' : duration(s.targetSeconds),
  maxTravel: s.maxTravelSeconds == null ? '' : duration(s.maxTravelSeconds),
  wood: String(s.reserve[0]),
  stone: String(s.reserve[1]),
  iron: String(s.reserve[2]),
  keepMerchants: String(s.keepMerchants),
  nobles: String(s.nobles ?? ''),
  senderGroup: String(s.senderGroup),
  receiverGroup: String(s.receiverGroup),
});

/** A group's name ("All", or "#id" once it is gone). @param {Settings} s @param {number} id @param {(key: string) => string} t */
const groupName = (s, id, t) => (id ? s.groups.find((g) => g[0] === id)?.[1] ?? `#${id}` : t('allGroups'));

/**
 * The settings in one line, shown when the form is folded, in the form's order:
 * "max 0:15 · All → All · reserve 0/0/0 · 0 merchants" (+ " · 3 nobles"); a script with its
 * own time starts with it ("building 1:00", "next run 8:00").
 * @param {Settings} s @param {(key: string) => string} t
 */
export function settingsLine(s, t) {
  const travel = travelCap(s);
  return [
    ...(s.targetSeconds != null ? [fill(t('lineTarget'), { time: duration(s.targetSeconds) })] : []),
    travel == null ? t('lineNoTravel') : fill(t('lineTravel'), { time: duration(travel) }),
    `${groupName(s, s.senderGroup, t)} → ${groupName(s, s.receiverGroup, t)}`,
    fill(t('lineReserve'), { wood: fmt(s.reserve[0]), stone: fmt(s.reserve[1]), iron: fmt(s.reserve[2]) }),
    fill(t('lineMerchants'), { n: fmt(s.keepMerchants) }),
    ...(s.mode === 'packages' && s.nobles ? [fill(t('lineNobles'), { n: fmt(s.nobles) })] : []),
  ].join(' · ');
}
