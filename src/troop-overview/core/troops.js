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
 * The account's troops. Own: at home, standing in your other villages, supporting other
 * players, on the way (attacks, support), returning, total (the first five add up to it).
 * Plus the support other players have in your villages. Own-to-own support counts once,
 * as own (never as received).
 * @param {Unit[]} units @param {Array<Place & VillageTroops>} villages
 * @param {Stack[]} out  support sent (away_detail) @param {Stack[]} inn  support in your villages (support_detail)
 * @param {Counts} [returning]  own troops coming home (commands overview, type=return), in `units` order
 */
export function summary(units, villages, out, inn, returning = units.map(() => 0)) {
  const zero = units.map(() => 0);
  /** @param {(v: Place & VillageTroops) => Counts} pick */
  const sum = (pick) => villages.reduce((acc, v) => add(acc, pick(v)), zero);
  /** @param {Stack[]} stacks */
  const stacked = (stacks) => stacks.reduce((acc, s) => add(acc, s.units), zero);
  const home = sum((v) => v.home);
  const away = sum((v) => v.away);
  const moving = sum((v) => v.moving);
  const ownVillages = stacked(out.filter((s) => !s.owner));
  // In transit = on the way + returning. The two pages are read a moment apart: a
  // command that arrived in between never makes returning more than in transit.
  const back = returning.map((n, i) => Math.min(n, moving[i]));
  const rows = {
    home,
    ownVillages,
    // The rest of what is outside: the overview's own number, so the rows add up to total.
    others: away.map((n, i) => Math.max(0, n - ownVillages[i])),
    going: moving.map((n, i) => n - back[i]),
    returning: back,
    // NOT the overview's "total" row: that counts own troops standing in another own
    // village twice, at the sender (outside) and again at the village they stand in
    // (verified on enc1: the difference is exactly that support, per village).
    total: home.map((n, i) => n + away[i] + moving[i]),
    received: stacked(inn.filter((s) => s.owner)),
  };
  return /** @type {Record<keyof typeof rows, { counts: Counts, pop: number }>} */ (
    Object.fromEntries(Object.entries(rows).map(([k, counts]) => [k, { counts, pop: popOf(units, counts) }])));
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

/**
 * @typedef {{ other: Place, owner: Stack['owner'], tribe: Stack['tribe'], stacks: Stack[], counts: Counts, pop: number }} VillageTotal
 *   one village on the other end, all stacks there summed (the level under a group: you
 *   see a village's total, not the own villages that make it up)
 */

/**
 * The stacks summed per village on the other end, biggest first.
 * @param {Stack[]} stacks @param {Unit[]} units @returns {VillageTotal[]}
 */
export function villagesOf(stacks, units) {
  /** @type {Map<number, VillageTotal>} */
  const byId = new Map();
  for (const s of stacks) {
    const v = byId.get(s.other.id) ?? { other: s.other, owner: s.owner, tribe: s.tribe, stacks: [], counts: units.map(() => 0), pop: 0 };
    v.stacks.push(s);
    v.counts = add(v.counts, s.units);
    byId.set(s.other.id, v);
  }
  return [...byId.values()].map((v) => ({ ...v, pop: popOf(units, v.counts) })).sort((a, b) => b.pop - a.pop || placeLabel(a.other).localeCompare(placeLabel(b.other)));
}

/**
 * The summary after these stacks were recalled (own troops: from outside to returning)
 * or sent back (other players' support: no longer received). Own-to-own support is own
 * troops either way, from whichever tab. Nothing else is known until a refresh.
 * @param {Unit[]} units @param {ReturnType<typeof summary>} sum @param {Stack[]} stacks @param {'out' | 'in'} dir
 */
export function afterRecall(units, sum, stacks, dir) {
  /** @param {Stack[]} list */
  const moved = (list) => list.reduce((acc, s) => add(acc, s.units), units.map(() => 0));
  /** @param {Counts} c @param {Counts} m @param {number} sign */
  const row = (c, m, sign) => {
    const counts = c.map((n, i) => Math.max(0, n + sign * m[i]));
    return { counts, pop: popOf(units, counts) };
  };
  const own = moved(stacks.filter((s) => !s.owner));
  const theirs = moved(stacks.filter((s) => s.owner));
  const mine = dir === 'out' ? add(own, theirs) : own; // what of yours is now on the way home
  return {
    ...sum,
    ownVillages: row(sum.ownVillages.counts, own, -1),
    others: dir === 'out' ? row(sum.others.counts, theirs, -1) : sum.others,
    returning: row(sum.returning.counts, mine, 1),
    received: dir === 'in' ? row(sum.received.counts, theirs, -1) : sum.received,
  };
}

/**
 * Farm space over the villages read (Production overview: used / max population per
 * village). Free = what can still be trained or built; full = no space left.
 * @param {Array<{ id: number, name: string, x: number, y: number, pop?: { used: number, max: number } | null }>} villages
 * @param {number} [top]  how many villages with the most free space to name
 */
export function farmSpace(villages, top = 5) {
  const known = villages.filter((v) => v.pop);
  const free = (/** @type {typeof known[number]} */ v) => Math.max(0, (v.pop?.max ?? 0) - (v.pop?.used ?? 0));
  return {
    used: known.reduce((n, v) => n + (v.pop?.used ?? 0), 0),
    max: known.reduce((n, v) => n + (v.pop?.max ?? 0), 0),
    free: known.reduce((n, v) => n + free(v), 0),
    full: known.filter((v) => free(v) === 0).length,
    villages: known.length,
    most: [...known].sort((a, b) => free(b) - free(a)).slice(0, top).filter((v) => free(v) > 0).map((v) => ({ place: { id: v.id, name: v.name, x: v.x, y: v.y }, free: free(v) })),
  };
}
