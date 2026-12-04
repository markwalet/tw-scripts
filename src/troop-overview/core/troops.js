// troop-overview/core/troops.js — the parsed troop overview -> what the popup shows: one
// summary (home / supporting / in transit / total, support received) and the support
// stacks grouped (by player, tribe, village or own village), searched and filtered. Pure.
// Population (farm space) is the one number per row: it adds unlike units up, so a group
// reads at a glance; the units themselves show only where they are not 0.

/** @typedef {import('./parse-units.js').Unit} Unit */
/** @typedef {import('./parse-units.js').Counts} Counts */
/** @typedef {import('./parse-units.js').Stack} Stack */
/** @typedef {import('./parse-units.js').Place} Place */
/** @typedef {import('./parse-units.js').VillageTroops} VillageTroops */

/** Farm space per unit (the same on every world). Militia takes none. */
export const POP = /** @type {Record<string, number>} */ ({
  spear: 1, sword: 1, axe: 1, archer: 1, spy: 2, light: 4, marcher: 5, heavy: 6, ram: 5, catapult: 8, knight: 10, snob: 100, militia: 0,
});

/** @param {Unit[]} units @param {Counts} counts */
export const popOf = (units, counts) => counts.reduce((sum, n, i) => sum + n * (POP[units[i].key] ?? 1), 0);

/** @param {Counts} a @param {Counts} b */
const add = (a, b) => a.map((x, i) => x + b[i]);

/** 12345 -> "12.345" (TW's thousands dot). @param {number} n */
export const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * The account's troops: own at home, outside (supporting), in transit, own total, and the
 * support others (and your own villages) have in your villages.
 * @param {Unit[]} units @param {Array<Place & VillageTroops>} villages
 */
export function summary(units, villages) {
  const zero = units.map(() => 0);
  /** @param {(v: Place & VillageTroops) => Counts} pick */
  const sum = (pick) => villages.reduce((acc, v) => add(acc, pick(v)), zero);
  const rows = {
    home: sum((v) => v.home),
    away: sum((v) => v.away),
    moving: sum((v) => v.moving),
    total: sum((v) => v.total),
    received: sum((v) => v.there.map((n, i) => Math.max(0, n - v.home[i]))),
  };
  return Object.fromEntries(Object.entries(rows).map(([k, counts]) => [k, { counts, pop: popOf(units, counts) }]));
}

/** @typedef {'player' | 'tribe' | 'village' | 'own'} GroupBy */
/**
 * @typedef {{ key: string, by: GroupBy, label: string, sub: string, link: { screen: string, id: number } | null,
 *   villages: number, stacks: Stack[], counts: Counts, pop: number }} Group
 *   label '' = your own villages (the popup says so). villages: distinct villages on the
 *   other end (or, grouped by village, distinct own villages).
 */

/** "Name (500|500)" @param {Place} p */
export const placeLabel = (p) => (Number.isFinite(p.x) ? `${p.name} (${p.x}|${p.y})` : p.name);

/**
 * Case-insensitive search over everything a stack names: the other village (name,
 * coordinates), its owner and tribe, and the own village. Every word must match.
 * @param {Stack} s @param {string} query @param {Map<number, Place>} own
 */
export function matches(s, query, own) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const at = own.get(s.at);
  const text = [placeLabel(s.other), s.owner?.name, s.tribe?.tag, s.tribe?.name, at && placeLabel(at)].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => text.includes(w));
}

/**
 * @param {Stack[]} stacks
 * @param {{ by: GroupBy, query?: string, unit?: string, units: Unit[], own: Map<number, Place> }} opts
 *   unit: only stacks with at least one of this unit ('' = all)
 * @returns {{ groups: Group[], stacks: number, pop: number }}
 */
export function groupStacks(stacks, { by, query = '', unit = '', units, own }) {
  const u = unit ? units.findIndex((x) => x.key === unit) : -1;
  const kept = stacks.filter((s) => (u < 0 || s.units[u] > 0) && matches(s, query, own));
  /** @type {Map<string, Group>} */
  const groups = new Map();
  for (const s of kept) {
    const g = groupOf(s, by, own);
    const cur = groups.get(g.key) ?? { ...g, by, villages: 0, stacks: [], counts: units.map(() => 0), pop: 0 };
    cur.stacks.push(s);
    cur.counts = add(cur.counts, s.units);
    groups.set(g.key, cur);
  }
  const list = [...groups.values()].map((g) => ({
    ...g,
    pop: popOf(units, g.counts),
    villages: new Set(g.stacks.map((s) => (by === 'village' ? s.at : s.other.id))).size,
    // Biggest first inside a group too.
    stacks: g.stacks.sort((a, b) => popOf(units, b.units) - popOf(units, a.units)),
  }));
  list.sort((a, b) => b.pop - a.pop || a.label.localeCompare(b.label));
  return { groups: list, stacks: kept.length, pop: list.reduce((n, g) => n + g.pop, 0) };
}

/** @param {Stack} s @param {GroupBy} by @param {Map<number, Place>} own */
function groupOf(s, by, own) {
  if (by === 'tribe') {
    if (s.tribe) return { key: `t${s.tribe.id}`, label: s.tribe.tag, sub: s.tribe.name, link: { screen: 'info_ally', id: s.tribe.id } };
    return s.owner ? { key: 't-', label: '-', sub: '', link: null } : { key: 'own', label: '', sub: '', link: null };
  }
  if (by === 'village') {
    return { key: `v${s.other.id}`, label: placeLabel(s.other), sub: s.owner ? s.owner.name + (s.tribe ? ` [${s.tribe.tag}]` : '') : '', link: { screen: 'info_village', id: s.other.id } };
  }
  if (by === 'own') {
    const at = own.get(s.at);
    return { key: `o${s.at}`, label: at ? placeLabel(at) : String(s.at), sub: '', link: { screen: 'info_village', id: s.at } };
  }
  if (!s.owner) return { key: 'own', label: '', sub: '', link: null };
  return { key: `p${s.owner.id}`, label: s.owner.name, sub: s.tribe ? s.tribe.tag : '', link: { screen: 'info_player', id: s.owner.id } };
}
