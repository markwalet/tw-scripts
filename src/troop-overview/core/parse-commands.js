// troop-overview/core/parse-commands.js — the premium commands overview
// (overview_villages&mode=commands&type=return) -> the own troops coming home. Pure.
// Verified on a real enc1 page (test/fixtures/troop-overview/commands-return.html).
//
// table#commands_table, one tr per command: `[data-command-type][data-command-id]` (the
// first one in the row; a returning attack carries a second marker), then units as
// td.unit-item in the order of the header images. The page holds every row the game's
// "return" filter shows, so any type counts as returning (seen: back = support you
// withdrew, other_back = sent back by the village's owner, return = attacks coming home).
// "Show all" (page=-1) stops at 1000 rows; the paging nav links 25-row pages.

import { parseHtml, find, findAll, hasClass, is, intOf, textOf } from '../../shared/html.js';
import { pageNumbers } from '../../shared/overview.js';
import { unitColumns } from './parse-units.js';

/** @typedef {import('./parse-units.js').Unit} Unit */
/** @typedef {import('./parse-units.js').Counts} Counts */
/** @typedef {{ id: number, type: string, units: Counts }} Command */

/** The most rows "show all" (page=-1) holds (seen on enc1: 1000 of ~2500). */
export const SHOW_ALL_CAP = 1000;

/** @param {string} html */
export function parseCommands(html) {
  const root = parseHtml(html);
  const table = find(root, is({ tag: 'table', id: 'commands_table' }));
  /** @type {Command[]} */
  const commands = [];
  /** @type {string[]} */
  const warnings = [];
  const size = find(root, (e) => e.tag === 'input' && e.attrs.name === 'page_size');
  const pageSize = size ? intOf(size.attrs.value || '') : NaN;
  const pages = pageNumbers(root);
  // No table = no commands of this kind (the game leaves it out when empty).
  if (!table) return { commands, units: /** @type {Unit[]} */ ([]), pages, pageSize, warnings };
  const units = unitColumns(table);
  let skipped = 0;
  for (const tr of findAll(table, is({ tag: 'tr' }))) {
    const marker = find(tr, (e) => !!e.attrs['data-command-type'] && !!e.attrs['data-command-id']);
    if (!marker) continue;
    const counts = findAll(tr, (e) => e.tag === 'td' && hasClass(e, 'unit-item')).map((td) => intOf(textOf(td)));
    if (counts.length !== units.length || !counts.every(Number.isFinite)) {
      skipped += 1;
      continue;
    }
    commands.push({ id: +marker.attrs['data-command-id'], type: marker.attrs['data-command-type'], units: counts });
  }
  if (skipped) warnings.push(`commands: ${skipped} rows not readable`);
  return { commands, units, pages, pageSize, warnings };
}

/**
 * Every command of one filter: "show all" first; when that hit the cap, the 25-row pages
 * after it (as far as the nav links), at most `maxExtra` requests. Counted once by id.
 * The caller's fetchPage goes through the throttled queue.
 * @param {{ fetchPage: (page: number) => Promise<string>, maxExtra?: number }} opts
 */
export async function loadCommands({ fetchPage, maxExtra = 20 }) {
  const first = parseCommands(await fetchPage(-1));
  const warnings = [...first.warnings];
  /** @type {Map<number, Command>} */
  const byId = new Map(first.commands.map((c) => [c.id, c]));
  if (first.commands.length >= SHOW_ALL_CAP && first.pageSize > 0 && first.pages.length) {
    const from = Math.floor(SHOW_ALL_CAP / first.pageSize);
    const rest = first.pages.filter((p) => p >= from);
    for (const p of rest.slice(0, maxExtra)) {
      const page = parseCommands(await fetchPage(p));
      for (const c of page.commands) if (!byId.has(c.id)) byId.set(c.id, c);
    }
    if (rest.length > maxExtra) warnings.push(`commands: read ${SHOW_ALL_CAP + maxExtra * first.pageSize} of about ${(Math.max(...first.pages) + 1) * first.pageSize}`);
  }
  return { commands: [...byId.values()], units: first.units, warnings };
}

/**
 * The commands summed per type (and in all), in the given unit order. A command page with
 * other unit columns is mapped by unit key.
 * @param {Command[]} commands @param {Unit[]} from  the commands page's units @param {Unit[]} to
 */
export function sumCommands(commands, from, to) {
  const at = to.map((u) => from.findIndex((x) => x.key === u.key));
  /** @param {Counts} c */
  const map = (c) => at.map((i) => (i < 0 ? 0 : c[i]));
  /** @type {Record<string, Counts>} */
  const byType = {};
  const all = to.map(() => 0);
  for (const c of commands) {
    const m = map(c.units);
    byType[c.type] = (byType[c.type] ?? to.map(() => 0)).map((n, i) => n + m[i]);
    m.forEach((n, i) => { all[i] += n; });
  }
  return { all, byType };
}
