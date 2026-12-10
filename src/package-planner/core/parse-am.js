// @ts-check
// package-planner/core/parse-am.js — the Account Manager's construction pages
// (DESIGN-package-planner.md §10). Pure.
//
// `am_village` (seen on enc1, 2026-11-21): table#village_table, one tr.row_a/.row_b per
// village; the id is input.am_village_edit[value] (= span.village_anchor[data-id]); the
// template is the 2nd cell as plain text (no id); an Active row's status cell holds the
// Pause link `…action=village_status&village=<id>&status=1&h=…`. Rows without that link
// (Not managed; Paused, whose Continue link has no status=) get no demand. Never reads the translated status text.
// The template dropdown (select[name=template], top and bottom of the list) maps names
// to ids: options read "Classic", system templates "Resources (System)".
//
// Template page (`am_village&mode=queue&template=<id>`): one .sortable_row[data-building]
// per step with its target level in .level_absolute ("(Level 10)"); the farm setting is
// input[name=farm_upgrade_toggle] + select[name=population_upgrades] ("Less than N%
// population available", value N). Selectors from lllll llll's balancer, the rendered page
// seen on enc1. TODO(live): the template page's HTML itself.

import { parseHtml, find, findAll, textOf, childElements, hasClass, intOf } from '../../shared/html.js';

/** @typedef {import('../../shared/html.js').El} El */
/** @typedef {{ id: number, template: string, active: boolean }} AmVillage */
/** @typedef {{ building: string, level: number }} TemplateStep */
/** @typedef {{ steps: TemplateStep[], farm: { on: boolean, pct: number } }} Template */

/** Whitespace collapsed and trimmed. @param {string} s */
const clean = (s) => s.replace(/\s+/g, ' ').trim();

/** @param {string} html */
export function parseAmVillages(html) {
  const root = parseHtml(html);
  /** @type {string[]} */
  const warnings = [];
  /** @type {AmVillage[]} */
  const villages = [];
  const table = find(root, (e) => e.tag === 'table' && e.attrs.id === 'village_table');
  if (!table) warnings.push('account manager: village table not found');
  const rows = table ? findAll(table, (e) => e.tag === 'tr' && (hasClass(e, 'row_a') || hasClass(e, 'row_b'))) : [];
  for (const tr of rows) {
    const box = find(tr, (e) => e.tag === 'input' && hasClass(e, 'am_village_edit'));
    const anchor = find(tr, (e) => hasClass(e, 'village_anchor') && !!e.attrs['data-id']);
    const id = intOf(box?.attrs.value || anchor?.attrs['data-id'] || '');
    const cells = childElements(tr, 'td');
    if (!Number.isFinite(id) || cells.length < 2) continue;
    const active = !!find(tr, (e) => e.tag === 'a' && /[?&]action=village_status\b/.test(e.attrs.href || '') && /[?&]status=1\b/.test(e.attrs.href || ''));
    villages.push({ id, template: clean(textOf(cells[1])), active });
  }

  /** @type {Map<string, number>} template name -> id */
  const templates = new Map();
  for (const select of findAll(root, (e) => e.tag === 'select' && e.attrs.name === 'template')) {
    for (const o of findAll(select, (e) => e.tag === 'option')) {
      const id = intOf(o.attrs.value || '');
      // An unclosed <option> holds the next ones: its own text only.
      const name = clean(o.children.filter((c) => c.tag === '#text').map(textOf).join(''));
      if (Number.isFinite(id) && name && !templates.has(name)) templates.set(name, id);
    }
  }
  return { villages, templates, warnings };
}

/**
 * The template id for the name a row shows: exact, or the dropdown's "Name (System)".
 * @param {string} name @param {Map<string, number>} templates @returns {number | null}
 */
export function templateId(name, templates) {
  const exact = templates.get(name);
  if (exact != null) return exact;
  for (const [option, id] of templates) if (option.replace(/\s*\([^()]*\)$/, '') === name) return id;
  return null;
}

/** @param {string} html @returns {Template & { warnings: string[] }} */
export function parseAmTemplate(html) {
  const root = parseHtml(html);
  /** @type {string[]} */
  const warnings = [];
  /** @type {TemplateStep[]} */
  const steps = [];
  for (const row of findAll(root, (e) => hasClass(e, 'sortable_row') && !!e.attrs['data-building'])) {
    const abs = find(row, (e) => hasClass(e, 'level_absolute'));
    const level = abs ? intOf(textOf(abs)) : NaN;
    if (Number.isFinite(level)) steps.push({ building: row.attrs['data-building'], level });
  }
  if (!steps.length) warnings.push('account manager: template without readable steps');
  const toggle = find(root, (e) => e.tag === 'input' && e.attrs.name === 'farm_upgrade_toggle');
  const select = find(root, (e) => e.tag === 'select' && e.attrs.name === 'population_upgrades');
  const options = select ? findAll(select, (e) => e.tag === 'option') : [];
  const chosen = options.find((o) => 'selected' in o.attrs) ?? options[0];
  const pct = chosen ? intOf(chosen.attrs.value || '') : NaN;
  const on = !!toggle && 'checked' in toggle.attrs && Number.isFinite(pct);
  return { steps, farm: { on, pct: on ? pct : 0 }, warnings };
}
