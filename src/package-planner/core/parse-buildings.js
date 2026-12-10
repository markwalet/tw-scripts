// package-planner/core/parse-buildings.js — Buildings overview
// (overview_villages&mode=buildings) -> academy level per village id. Pure.
//
// Verified on a real enc1 page: table#buildings_table, one <tr id="v_<id>"> per village
// (also span.quickedit-vn[data-id]); the academy is td.upgrade_building.b_snob. Level 0
// renders as <span class="hidden">0</span>, so read the text, not visibility. The column
// set differs per world, so we use the b_<building> class, never a column index.
// Mines (b_wood/b_stone/b_iron) give the production rate for the warehouse margin (§5).
// Build mode (§10) reads every b_<building> level and the queued steps: one .queue_icon
// per step, its building image's file name is the building ("…/buildings/main.webp"; a
// saved page renames duplicates "main(1).webp"), its tooltip says when that step is done
// ("Warehouse - today at 13:09", seen on enc1). Only the tooltip's digits are read (the
// clock time, the same in every language); the last step's is the queue's end. The levels
// shown are without the queue. Verified live on enc1 (2026-11-22): every queued village's
// end time read, no warning. The column headers' images carry the game's own building names
// (`<th><a …order=snob><img src="…/buildings/snob.webp" data-title="Academy">`): build mode's
// cards name the steps with them, in the game's language.

import { parseHtml, find, findAll, textOf, hasClass, intOf, is } from '../../shared/html.js';
import { headerVillageCount, pageNumbers } from '../../shared/overview.js';

/** @typedef {import('../../shared/html.js').El} El */

/**
 * The last clock time in a tooltip ("Warehouse - today at 13:09" -> 47340), digits only;
 * null when there is none.
 * @param {string} text
 */
export function clockSeconds(text) {
  const m = [...text.matchAll(/(\d{1,2}):(\d{2})(?::(\d{2}))?/g)].pop();
  return m ? +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0) : null;
}

/** The building key in an image's file name ("…/buildings/main.webp", "main(1).webp"); '' = none. @param {El | undefined} img */
const buildingOf = (img) => /([a-z_]+)(?:\(\d+\))?\d*\.(?:webp|png|gif)(?:\?|$)/.exec(img?.attrs.src ?? '')?.[1] ?? '';

/** An element's tooltip text: TW moves `title` to `data-title` once rendered. @param {El | undefined} e */
const tipOf = (e) => e?.attrs.title || e?.attrs['data-title'] || '';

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
  /** @type {Map<number, number | null>} village id -> clock time the queue ends (seconds after midnight; null = unreadable) */
  const queueEnd = new Map();
  /** @type {Map<string, string>} building key -> the game's own name (the column headers' tooltips, in the game's language) */
  const names = new Map();
  const pages = pageNumbers(root);
  const table = find(root, is({ tag: 'table', id: 'buildings_table' }));
  if (!table) {
    warnings.push('buildings: buildings table not found');
    return { levels, mines, all, queue, queueEnd, names, expectedCount: null, pages, warnings };
  }
  for (const th of findAll(table, (e) => e.tag === 'th')) {
    // Any header image with a tooltip: only building keys are ever looked up.
    const img = find(th, (e) => e.tag === 'img');
    const key = buildingOf(img);
    if (key && tipOf(img) && !names.has(key)) names.set(key, tipOf(img));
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
    const icons = findAll(tr, (e) => hasClass(e, 'queue_icon')).map((q) => {
      const imgs = findAll(q, (e) => e.tag === 'img');
      // The building's image (a cancel icon may sit next to it).
      const img = imgs.find((e) => /\/buildings\//.test(e.attrs.src || '')) ?? imgs[0];
      const building = buildingOf(img);
      const tip = tipOf(img) || tipOf(q);
      return { building, end: clockSeconds(tip) };
    }).filter((x) => x.building);
    queue.set(villageId(tr), icons.map((x) => x.building));
    queueEnd.set(villageId(tr), icons.length ? icons[icons.length - 1].end : null);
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
    queueEnd,
    names,
    expectedCount: headerVillageCount(table),
    pages,
    warnings,
  };
}

/**
 * @typedef {{ academy: number, mines: [number, number, number] | null, levels: Record<string, number>, queue: string[], queueEnd: number | null }} BuildingsRow
 *   queueEnd: clock time the build queue ends (seconds after midnight, server time; null = none or unreadable)
 */

/** parseBuildings in the shape loadOverview() takes: academy + mine levels, every level and the queue, keyed by village id. @param {string} html */
export function buildingsEntries(html) {
  const { levels, mines, all, queue, queueEnd, ...rest } = parseBuildings(html); // rest: names, paging, warnings
  return { ...rest, entries: [...levels.entries()].map(([id, academy]) => /** @type {[number, BuildingsRow]} */ ([id, { academy, mines: mines.get(id) || null, levels: all.get(id) ?? {}, queue: queue.get(id) ?? [], queueEnd: queueEnd.get(id) ?? null }])) };
}
