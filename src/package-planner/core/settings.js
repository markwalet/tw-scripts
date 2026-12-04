// @ts-check
// package-planner/core/settings.js — the planner's per-world settings (DESIGN-package-
// planner.md §6): schema + migration on the shared store, the solver options they become,
// the edit form's parsing and the collapsed one-line summary. Pure (storage is injected).

import { createSettingsStore } from '../../shared/settings-store.js';
import { fill, plural } from './i18n.js';
import { fmt, hm, hms } from './plan-view.js';
import { RES } from './world-config.js';

/**
 * @typedef {{
 *   maxTravelSeconds: number | null,   null = no limit
 *   reserve: [number, number, number], wood, clay, iron kept in every sender
 *   keepMerchants: number,
 *   bufferPct: number,                 warehouse buffer (on top of the production margin)
 *   countProduction: boolean,          count each target's own production until its last arrival
 *   nobles: number | null,             collect for this many new nobles; null = as many packages as possible
 *   senderGroup: number,               village group id, 0 = all
 *   receiverGroup: number,
 *   groups: Array<[number, string]>,   the player's groups (id, name) as last read from an overview
 *   mode: 'packages' | 'build' | 'balance',  the last plan button used; build = the Account Manager's
 *                                      next steps (§10), balance = no warehouse full before the next run (§11)
 *   buildTargetSeconds: number,        build mode: building time each village should have covered
 *   balanceSeconds: number,            balance mode: the next run, no warehouse should fill up before it
 * }} Settings
 */

/** @returns {Settings} */
const defaults = () => ({ maxTravelSeconds: null, reserve: [0, 0, 0], keepMerchants: 0, bufferPct: 2, countProduction: true, nobles: null, senderGroup: 0, receiverGroup: 0, groups: [], mode: 'packages', buildTargetSeconds: 3600, balanceSeconds: 8 * 3600 });

/** A non-negative finite number, else the fallback. @param {unknown} v @param {number} fallback */
const amount = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);

/** A village group id, 0 (all) when not one. @param {any} v @returns {number} */
const groupId = (v) => (Number.isInteger(v) && v > 0 ? v : 0);

/**
 * Any stored (or imported) object -> valid v1 settings: valid fields are kept, broken or
 * missing ones get their default. Later versions add their fields here (#10 groups) and
 * keep reading the old ones.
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
    bufferPct: amount(raw.bufferPct, base.bufferPct),
    countProduction: typeof raw.countProduction === 'boolean' ? raw.countProduction : base.countProduction,
    nobles: Math.floor(amount(raw.nobles, 0)) || null,
    senderGroup: groupId(raw.senderGroup),
    receiverGroup: groupId(raw.receiverGroup),
    groups: Array.isArray(raw.groups) ? raw.groups.filter((g) => groupId(g?.[0]) && typeof g[1] == 'string') : [],
    mode: raw.mode === 'build' || raw.mode === 'balance' ? raw.mode : 'packages',
    buildTargetSeconds: amount(raw.buildTargetSeconds, 0) > 0 ? raw.buildTargetSeconds : base.buildTargetSeconds,
    balanceSeconds: amount(raw.balanceSeconds, 0) > 0 ? raw.balanceSeconds : base.balanceSeconds,
  };
}

export const settingsStore = createSettingsStore({ name: 'pp_settings', version: 1, defaults, migrate });

/**
 * Max travel time: the setting; without one, build mode caps trips at its target (a step is
 * due within that time, a later delivery leaves the village waiting), packages have none.
 * @param {Settings} s
 */
const travelCap = (s) => s.maxTravelSeconds ?? (s.mode === 'build' ? s.buildTargetSeconds : null);

/**
 * The solver options these settings set (merged over the ones from the world config).
 * @param {Settings} s @param {number} [maxPackages]  noble target: packages still missing
 */
export const solverOptions = (s, maxPackages = Infinity) => ({
  maxPackages,
  targetSeconds: s.buildTargetSeconds,
  horizonSeconds: s.balanceSeconds,
  maxTravelSeconds: travelCap(s) ?? Infinity,
  reserve: /** @type {Settings['reserve']} */ ([...s.reserve]),
  keepMerchants: s.keepMerchants,
  bufferPct: s.bufferPct,
  countProduction: s.countProduction,
});

/** @typedef {{ buildTarget: string, balanceHorizon: string, maxTravel: string, wood: string, stone: string, iron: string, keepMerchants: string, bufferPct: string, countProduction: string, nobles: string, senderGroup: string, receiverGroup: string }} FormFields */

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

/** "2,5" -> 2.5; "" -> 0. @param {string} v */
function parsePct(v) {
  const s = v.replace(',', '.');
  return s === '' ? 0 : /^\d+(\.\d+)?$/.test(s) ? +s : undefined;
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
  const bufferPct = take('bufferPct', parsePct(f.bufferPct.trim()), current.bufferPct);
  const nobles = take('nobles', parseCount(f.nobles.trim()), current.nobles) || null;
  const buildTargetSeconds = take('buildTarget', parseDuration(f.buildTarget.trim()) ?? undefined, current.buildTargetSeconds);
  const balanceSeconds = take('balanceHorizon', parseDuration(f.balanceHorizon.trim()) ?? undefined, current.balanceSeconds);
  return {
    settings: { ...current, buildTargetSeconds, balanceSeconds, maxTravelSeconds, reserve: /** @type {Settings['reserve']} */ (reserve), keepMerchants, bufferPct, countProduction: !!f.countProduction, nobles, senderGroup: +f.senderGroup || 0, receiverGroup: +f.receiverGroup || 0 },
    invalid,
  };
}

/** Seconds -> the form's h:mm (h:mm:ss when it has seconds). @param {number} s */
const duration = (s) => (s % 60 ? hms(s) : hm(s));

/** @param {Settings} s @returns {FormFields} */
export const formFields = (s) => ({
  buildTarget: duration(s.buildTargetSeconds),
  balanceHorizon: duration(s.balanceSeconds),
  maxTravel: s.maxTravelSeconds == null ? '' : duration(s.maxTravelSeconds),
  wood: String(s.reserve[0]),
  stone: String(s.reserve[1]),
  iron: String(s.reserve[2]),
  keepMerchants: String(s.keepMerchants),
  bufferPct: String(s.bufferPct),
  /** A checkbox: '1' = ticked. */
  countProduction: s.countProduction ? '1' : '',
  nobles: String(s.nobles ?? ''),
  senderGroup: String(s.senderGroup),
  receiverGroup: String(s.receiverGroup),
});

/** A group's name for the collapsed line ("All", or "#id" once it is gone). @param {Settings} s @param {number} id @param {(key: string) => string} t */
export const groupName = (s, id, t) => (id ? s.groups.find((g) => g[0] === id)?.[1] ?? `#${id}` : t('allGroups'));

/**
 * The collapsed settings line:
 * "Max 3:00 · reserve 0/0/0 · keep 0 merchants · buffer 2% · All → All" (+ " · nobles: 3",
 * + " · target production not counted" when that is off: other scripts may spend it).
 * Build mode starts with "Build 1:00", balance mode with "Next run 8:00"; only package mode
 * has a noble target.
 * @param {Settings} s @param {(key: string) => string} t
 */
export function settingsLine(s, t) {
  const [wood, stone, iron] = s.reserve.map(fmt);
  const lead = s.mode === 'build' ? [fill(t('settingBuild'), { time: duration(s.buildTargetSeconds) })]
    : s.mode === 'balance' ? [fill(t('settingBalance'), { time: duration(s.balanceSeconds) })] : [];
  return lead.concat([
    travelCap(s) == null ? t('noTravelLimit') : fill(t('settingMax'), { time: duration(/** @type {number} */ (travelCap(s))) }),
    fill(t('settingReserve'), { wood, stone, iron }),
    plural(t, 'settingKeep', s.keepMerchants),
    fill(t('settingBuffer'), { pct: s.bufferPct }),
    `${groupName(s, s.senderGroup, t)} → ${groupName(s, s.receiverGroup, t)}`,
  ], s.nobles && s.mode === 'packages' ? fill(t('settingNobles'), { n: s.nobles }) : [], s.countProduction ? [] : t('settingNoProduction')).join(' · ');
}
