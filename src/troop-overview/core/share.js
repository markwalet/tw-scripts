// troop-overview/core/share.js — support as TW BBCode, to paste in a mail or forum post.
// Pure. What is shared is what the popup shows (tab, grouping, search, unit filter): one
// group with a line per village on the other end, or every group shown: its units on one
// line, its villages on the next.
// Plain lines, no table (the player's choice). Players, tribes and villages are BBCode
// links ([player], [ally], [coord]); units are the game's own icons ([unit]), only those
// not 0; numbers with TW's thousands dot.

import { fill } from './i18n.js';
import { fmt, villagesOf } from './troops.js';

/** @typedef {import('./parse-units.js').Unit} Unit */
/** @typedef {import('./parse-units.js').Place} Place */
/** @typedef {import('./parse-units.js').Stack} Stack */
/** @typedef {import('./troops.js').Group} Group */
/** @typedef {import('./troops.js').GroupBy} GroupBy */
/** @typedef {import('./troops.js').VillageTotal} VillageTotal */
/**
 * @typedef {{ units: Unit[], dir: 'out' | 'in', by: GroupBy, own: Map<number, Place>, t: (key: string) => string }} ShareOpts
 */

/** A village as a link with its name, or its name when its coordinates are unknown. @param {Place | undefined} p */
const coord = (p) => (!p ? '' : Number.isFinite(p.x) ? `[coord]${p.x}|${p.y}[/coord]` : p.name);

/** @param {{ name: string } | null} owner @param {{ tag: string } | null} tribe */
const playerOf = (owner, tribe) => (owner ? `[player]${owner.name}[/player]${tribe ? ` [ally]${tribe.tag}[/ally]` : ''}` : '');

/** The group's name as BBCode. @param {Group} g @param {ShareOpts} o */
function who(g, o) {
  if (g.label === '') return o.t('ownVillages');
  if (g.label === '-') return o.t('noTribe');
  const s = g.stacks[0];
  if (g.by === 'player') return playerOf(s.owner, s.tribe);
  if (g.by === 'tribe') return `[ally]${g.label}[/ally]`;
  if (g.by === 'village') return coord(s.other);
  return coord(o.own.get(s.at)) || g.label;
}

/** "410 [unit]spear[/unit] 425 [unit]sword[/unit]": only the units it holds. @param {number[]} c @param {ShareOpts} o */
const unitsOf = (c, o) => o.units.flatMap((u, i) => (c[i] > 0 ? [`${fmt(c[i])} [unit]${u.key}[/unit]`] : [])).join(' ');

/** "[b]Total:[/b] <units>" over the rows. @param {Array<{ counts: number[] }>} rows @param {ShareOpts} o */
const totalLine = (rows, o) => `[b]${o.t('shareTotal')}:[/b] ${unitsOf(o.units.map((_, i) => rows.reduce((n, r) => n + r.counts[i], 0)), o)}`;

/**
 * One line per row: "<label> — 410 [unit]spear[/unit] 425 [unit]sword[/unit]"; a total
 * line when there is more than one row.
 * @param {Array<{ label: string, counts: number[] }>} rows @param {ShareOpts} o
 */
function lines(rows, o) {
  const out = rows.map((r) => `${r.label} — ${unitsOf(r.counts, o)}`);
  if (rows.length > 1) out.push(totalLine(rows, o));
  return out.join('\n');
}

/** "[b]<title>[/b] (2 villages)" @param {string} title @param {number} villages @param {ShareOpts} o */
const heading = (title, villages, o) => `[b]${title}[/b] (${villages === 1 ? o.t('villagesOne') : fill(o.t('villagesN'), { n: fmt(villages) })})`;

/**
 * A village on the other end, with its player unless the group already is one player
 * (under a tribe without the tribe again).
 * @param {VillageTotal} v @param {GroupBy} by
 */
const villageLabel = (v, by) => (by !== 'player' && v.owner ? `${coord(v.other)} ${playerOf(v.owner, by === 'tribe' ? null : v.tribe)}` : coord(v.other));

/**
 * One group: a title (whose, how many villages) and a line per village on the
 * other end, biggest first.
 * @param {Group} g @param {ShareOpts} o @returns {string}
 */
export function shareGroup(g, o) {
  const vs = villagesOf(g.stacks, o.units);
  // Grouped by own village, the group is yours: where it was sent from / where it stands.
  const key = g.by === 'own' && g.label !== '' ? (o.dir === 'out' ? 'shareOutFrom' : 'shareInAt') : o.dir === 'out' ? 'shareOut' : 'shareIn';
  const rows = vs.map((v) => ({ label: villageLabel(v, g.by), counts: v.counts }));
  return `${heading(fill(o.t(key), { who: who(g, o) }), vs.length, o)}\n${lines(rows, o)}`;
}

/**
 * Every group shown: its name in bold with its units, then its villages on one line
 * ("[coord]…[/coord], …"); the total at the end. Grouped by village, a group is
 * one village: its name line says it all.
 * @param {Group[]} groups @param {ShareOpts} o @returns {string}
 */
export function shareAll(groups, o) {
  const villages = new Set(groups.flatMap((g) => g.stacks.map((s) => s.other.id))).size;
  const out = [heading(o.t(o.dir === 'out' ? 'shareAllOut' : 'shareAllIn'), villages, o)];
  for (const g of groups) {
    const s = g.stacks[0];
    const name = o.by === 'village' && s.owner ? `${who(g, o)} ${playerOf(s.owner, s.tribe)}` : who(g, o);
    out.push(`[b]${name}[/b] — ${unitsOf(g.counts, o)}`);
    if (o.by !== 'village') out.push(villagesOf(g.stacks, o.units).map((v) => villageLabel(v, g.by)).join(', '));
  }
  if (groups.length > 1) out.push(totalLine(groups, o));
  return out.join('\n');
}
