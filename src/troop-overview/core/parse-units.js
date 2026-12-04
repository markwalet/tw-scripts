// troop-overview/core/parse-units.js — the premium troop overview
// (overview_villages&mode=units) -> numbers. Pure. Verified on real enc1 pages
// (test/fixtures/troop-overview). Never reads text labels ("your own", "in village"…):
// rows by position, units by their header image (`unit/unit_spear.webp`), villages and
// players by link ids.
//
// type=complete: one <tbody class="row_marker"> per village, 5 rows in a fixed order:
//   own troops in the village, everything in the village (incl. support), own troops
//   outside (support), own troops in transit, own total.
// type=away_detail / support_detail: per own village a `tr.units_away` row (the troops in
//   the village), then one tr.row_a/row_b per support stack: its recall checkbox
//   `units_back[<own village>][]` = the stack id, `.village_anchor[data-player][data-id]` =
//   the OTHER village (where it stands / where it came from), then the owner
//   (`info_player` link, its title = the tribe's name) and tribe (`info_ally` link, the
//   tag). No owner link = one of your own villages. Then the distance, then the units.

import { parseHtml, find, findAll, textOf, hasClass, intOf, is, childElements } from '../../shared/html.js';
import { pageNumbers } from '../../shared/overview.js';

/** @typedef {import('../../shared/html.js').El} El */
/** @typedef {{ key: string, img: string, title: string }} Unit  title: TW's (translated) unit name */
/** @typedef {number[]} Counts  one number per unit, in the page's unit order */
/** @typedef {{ id: number, name: string, x: number, y: number }} Place */
/**
 * @typedef {{ home: Counts, there: Counts, away: Counts, moving: Counts, total: Counts }} VillageTroops
 *   home: own troops in the village; there: everything in it (own + support received);
 *   away: own troops outside (supporting); moving: own troops in transit; total: own total
 */
/**
 * @typedef {{ id: number, at: number, other: Place, owner: { id: number, name: string } | null,
 *   tribe: { id: number, tag: string, name: string } | null, distance: number, units: Counts }} Stack
 *   at: own village it belongs to (away: sent from; support: standing in). other: the other
 *   end. owner null = your own village.
 */

const COORDS = /^(.*?)\s*\((\d+)\|(\d+)\)\s*K\d+\s*$/;
const ID = (/** @type {string} */ param) => new RegExp(`[?&;]${param}=(\\d+)`);

/** "001| Gold (502|431) K45" -> name + coordinates. @param {string} text @param {number} id */
function place(text, id) {
  const m = COORDS.exec(text.replace(/\s+/g, ' ').trim());
  return m ? { id, name: m[1], x: +m[2], y: +m[3] } : { id, name: text.trim(), x: NaN, y: NaN };
}

/** Units in header order, from the header images. @param {El} table @returns {Unit[]} */
export function unitColumns(table) {
  return findAll(table, (e) => e.tag === 'img' && /\/unit\/unit_[a-z]+\./.test(e.attrs.src || '')).map((img) => ({
    key: /\/unit\/unit_([a-z]+)\./.exec(img.attrs.src)[1],
    img: img.attrs.src,
    title: img.attrs.title || '',
  }));
}

/** @param {El} tr @param {number} n @returns {Counts | null} */
function countsOf(tr, n) {
  const cells = findAll(tr, (e) => e.tag === 'td' && hasClass(e, 'unit-item')).map((td) => intOf(textOf(td)));
  return cells.length === n && cells.every(Number.isFinite) ? cells : null;
}

/** The own village of a row (rename widget: `.quickedit-vn[data-id]`). @param {El} el */
function ownVillage(el) {
  const vn = find(el, (e) => hasClass(e, 'quickedit-vn') && !!e.attrs['data-id']);
  if (!vn) return null;
  const label = find(vn, (e) => hasClass(e, 'quickedit-label'));
  return place(textOf(label || vn), +vn.attrs['data-id']);
}

/**
 * The page's own recall form (#overview_form): its action (carries the csrf `h` and
 * `support_type`) and its submit button (name + TW's translated label, e.g. "Withdraw").
 * null when the page has none.
 * @param {El} root
 * @returns {{ action: string, submitName: string, submitLabel: string } | null}
 */
export function recallForm(root) {
  const form = find(root, is({ tag: 'form', id: 'overview_form' }));
  const submit = form && find(form, (e) => e.tag === 'input' && e.attrs.type === 'submit' && !!e.attrs.name);
  if (!form || !submit || !/[?&]action=command_back\b/.test(form.attrs.action || '')) return null;
  return { action: form.attrs.action, submitName: submit.attrs.name, submitLabel: submit.attrs.value || '' };
}

/** @param {string} html */
function tableOf(html) {
  const root = parseHtml(html);
  const table = find(root, is({ tag: 'table', id: 'units_table' }));
  return { root, table, units: table ? unitColumns(table) : [] };
}

/**
 * type=complete -> per own village: home / there / away / moving / total.
 * @param {string} html
 */
export function parseCombined(html) {
  const { root, table, units } = tableOf(html);
  /** @type {Array<[number, Place & VillageTroops]>} */
  const entries = [];
  /** @type {string[]} */
  const warnings = [];
  if (!table || !units.length) return { entries, units, pages: pageNumbers(root), warnings: ['complete: no troop table'], expectedCount: null };
  let skipped = 0;
  for (const body of findAll(table, (e) => e.tag === 'tbody' && hasClass(e, 'row_marker'))) {
    const v = ownVillage(body);
    const rows = findAll(body, is({ tag: 'tr' })).map((tr) => countsOf(tr, units.length));
    if (!v || rows.length !== 5 || rows.some((r) => !r)) {
      skipped += 1;
      continue;
    }
    const [home, there, away, moving, total] = /** @type {Counts[]} */ (rows);
    entries.push([v.id, { ...v, home, there, away, moving, total }]);
  }
  if (skipped) warnings.push(`complete: ${skipped} villages not readable`);
  return { entries, units, pages: pageNumbers(root), warnings, expectedCount: null };
}

/**
 * type=away_detail (own troops elsewhere) or support_detail (support in own villages) ->
 * the stacks, per own village.
 * @param {string} html
 */
export function parseSupport(html) {
  const { root, table, units } = tableOf(html);
  /** @type {Array<[number, { village: Place, stacks: Stack[] }]>} */
  const entries = [];
  /** @type {string[]} */
  const warnings = [];
  if (!table || !units.length) return { entries, units, form: null, pages: pageNumbers(root), warnings: ['support: no troop table'], expectedCount: null };
  /** @type {{ village: Place, stacks: Stack[] } | null} */
  let current = null;
  let skipped = 0;
  for (const tr of findAll(table, is({ tag: 'tr' }))) {
    if (hasClass(tr, 'units_away')) {
      const v = ownVillage(tr);
      current = v ? { village: v, stacks: [] } : null;
      if (current) entries.push([current.village.id, current]);
      continue;
    }
    const box = find(tr, (e) => e.tag === 'input' && /^units_back\[\d+\]/.test(e.attrs.name || ''));
    if (!box) continue;
    const anchor = find(tr, (e) => hasClass(e, 'village_anchor') && !!e.attrs['data-id']);
    const units_ = countsOf(tr, units.length);
    const at = +(/^units_back\[(\d+)\]/.exec(box.attrs.name)?.[1] ?? NaN);
    if (!anchor || !units_ || !current || current.village.id !== at) {
      skipped += 1;
      continue;
    }
    const link = find(anchor, is({ tag: 'a' }));
    const playerA = find(tr, (e) => e.tag === 'a' && /screen=info_player\b/.test(e.attrs.href || ''));
    const allyA = find(tr, (e) => e.tag === 'a' && /screen=info_ally\b/.test(e.attrs.href || ''));
    // Distance: the cell right after the first one (the village cell); a number.
    const cells = childElements(tr, 'td');
    current.stacks.push({
      id: +box.attrs.value,
      at,
      other: place(textOf(link || anchor), +anchor.attrs['data-id']),
      owner: playerA ? { id: +(ID('id').exec(playerA.attrs.href)?.[1] ?? 0), name: textOf(playerA).trim() } : null,
      tribe: allyA ? { id: +(ID('id').exec(allyA.attrs.href)?.[1] ?? 0), tag: textOf(allyA).trim(), name: playerA?.attrs.title || '' } : null,
      distance: cells[1] ? intOf(textOf(cells[1])) : NaN,
      units: units_,
    });
  }
  if (skipped) warnings.push(`support: ${skipped} rows not readable`);
  return { entries, units, form: recallForm(root), pages: pageNumbers(root), warnings, expectedCount: null };
}
