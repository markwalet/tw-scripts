// package-planner/core/parse-buildings.js — Buildings overview
// (overview_villages&mode=buildings) -> academy level per village id. Pure.
//
// Verified on a real enc1 page: table#buildings_table, one <tr id="v_<id>"> per village
// (also span.quickedit-vn[data-id]); the academy is td.upgrade_building.b_snob. Level 0
// renders as <span class="hidden">0</span>, so read the text, not visibility. The column
// set differs per world, so we use the b_<building> class, never a column index.
// Mines (b_wood/b_stone/b_iron) give the production rate for the warehouse margin (§5).
// Build mode (§10) reads every b_<building> level and the queued steps: one
// .queue_icon img per step, its file name is the building ("…/buildings/main.webp"; a
// saved page renames duplicates "main(1).webp"). The levels shown are without the queue.
// TODO(live): queue icons on the Buildings overview (fixture has an empty queue; markup
// from lllll llll's balancer).

import { parseHtml, find, findAll, textOf, hasClass, intOf, is } from '../../shared/html.js';
import { headerVillageCount, pageNumbers } from './overview.js';

/** @typedef {import('../../shared/html.js').El} El */

/** @param {El} tr */
function villageId(tr) {
  const fromRow = /^v_(\d+)$/.exec(tr.attrs.id || '');
  if (fromRow) return parseInt(fromRow[1], 10);
  return intOf(find(tr, (e) => hasClass(e, 'quickedit-vn'))?.attrs['data-id'] || '');
}

/** Level in the row's td.<building> cell; NaN when the cell is missing. @param {El} tr @param {string} building */
function cellLevel(tr, building) {
  const cell = find(tr, (e) => e.tag === 'td' && hasClass(e, building));
  return cell ? intOf(textOf(cell)) : NaN;
}

/**
 * @param {string} html
 */
export function parseBuildings(html) {
  const root = parseHtml(html);
  /** @type {string[]} */
  const warnings = [];
  /** @type {Map<number, number>} village id -> academy level */
  const levels = new Map();
  /** @type {Map<number, [number, number, number]>} village id -> timber camp, clay pit, iron mine level */
  const mines = new Map();
  /** @type {Map<number, Record<string, number>>} village id -> level per building key */
  const all = new Map();
  /** @type {Map<number, string[]>} village id -> queued steps (building keys, in order) */
  const queue = new Map();
  const pages = pageNumbers(root);
  const table = find(root, is({ tag: 'table', id: 'buildings_table' }));
  if (!table) {
    warnings.push('buildings: buildings table not found');
    return { levels, mines, all, queue, expectedCount: null, pages, warnings };
  }

  const rows = findAll(table, (el) => el.tag === 'tr' && Number.isFinite(villageId(el)));
  let noAcademyCell = 0;
  for (const tr of rows) {
    const mine = ['b_wood', 'b_stone', 'b_iron'].map((b) => cellLevel(tr, b));
    if (mine.every(Number.isFinite)) mines.set(villageId(tr), /** @type {[number, number, number]} */ (mine));
    /** @type {Record<string, number>} */
    const lv = {};
    for (const td of findAll(tr, (e) => e.tag === 'td' && hasClass(e, 'upgrade_building'))) {
      const key = (td.attrs.class || '').split(/\s+/).find((c) => c.startsWith('b_'))?.slice(2);
      const level = intOf(textOf(td));
      if (key) lv[key] = Number.isFinite(level) ? level : 0;
    }
    all.set(villageId(tr), lv);
    queue.set(villageId(tr), findAll(tr, (e) => hasClass(e, 'queue_icon'))
      .map((q) => find(q, (e) => e.tag === 'img')?.attrs.src ?? '')
      .map((src) => /([a-z_]+)(?:\(\d+\))?\d*\.(?:webp|png|gif)(?:\?|$)/.exec(src)?.[1] ?? '')
      .filter(Boolean));
    const cell = find(tr, (e) => e.tag === 'td' && hasClass(e, 'b_snob'));
    if (!cell) {
      noAcademyCell += 1;
      continue;
    }
    const level = intOf(textOf(cell));
    levels.set(villageId(tr), Number.isFinite(level) ? level : 0);
  }
  if (noAcademyCell) warnings.push(`buildings: ${noAcademyCell} of ${rows.length} rows have no academy cell (td.b_snob)`);

  return {
    levels,
    mines,
    all,
    queue,
    expectedCount: headerVillageCount(table),
    pages,
    warnings,
  };
}

/**
 * @typedef {{ academy: number, mines: [number, number, number] | null, levels: Record<string, number>, queue: string[] }} BuildingsRow
 */

/** parseBuildings in the shape loadOverview() takes: academy + mine levels, every level and the queue, keyed by village id. @param {string} html */
export function buildingsEntries(html) {
  const { levels, mines, all, queue, ...rest } = parseBuildings(html);
  return { ...rest, entries: [...levels.entries()].map(([id, academy]) => /** @type {[number, BuildingsRow]} */ ([id, { academy, mines: mines.get(id) || null, levels: all.get(id) ?? {}, queue: queue.get(id) ?? [] }])) };
}
