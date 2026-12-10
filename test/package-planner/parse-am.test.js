import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmVillages, parseAmTemplate, templateId } from '../../src/package-planner/core/parse-am.js';

// Rows as seen in the Inspect panel on enc1 (2026-11-21), village anchors trimmed.
const row = (cls, id, template, status) => `
<tr class="${cls}">
  <td><input class="am_village_edit" type="checkbox" name="villages[]" value="${id}">
    <span class="village_anchor contexted" data-player="1" data-id="${id}"><a href="/game.php?village=${id}&amp;screen=overview">Village ${id} (500|500) K55</a></span></td>
  <td>${template}</td>
  <td>0 / 50</td>
  <td>${status}</td>
  <td>${status.includes('Pause') ? '<a href="/game.php?village=9063&amp;screen=am_village&amp;action=village_remove&amp;village=' + id + '&amp;h=x">Remove</a>' : ''}</td>
</tr>`;
const pause = (id) => ` Active ( <a href="/game.php?village=9063&amp;screen=am_village&amp;action=village_status&amp;village=${id}&amp;status=1&amp;h=d70302">Pause</a> ) `;
// A paused row as seen live (enc1, 2026-12-10): "Continue", and its link has no status= at all.
const resume = (id) => ` Paused ( <a href="/game.php?village=9063&amp;screen=am_village&amp;action=village_status&amp;village=${id}&amp;h=d70302">Continue</a> ) `;
const select = `<select name="template"><option value="12">Resources (System)</option><option value="13">Offensive (System)</option><option value="40">Classic</option></select>`;

const PAGE = `<html><body>
<form>Action: <select name="action"><option value="1">Use template</option></select> Template: ${select}
<table id="village_table" class="vis">
<tr><th>Village</th><th>Template</th><th>Orders</th><th>Status</th><th>Remove</th></tr>
${row('row_a', 8001, '', 'Not managed')}
${row('row_b', 8945, 'Classic', pause(8945))}
${row('row_a', 8946, 'Classic', resume(8946))}
${row('row_b', 8947, '\n\t Resources \n', pause(8947))}
</table>${select}</form></body></html>`;

test('am_village: id, template name and Active (the status=1 Pause link) per row', () => {
  const { villages, warnings } = parseAmVillages(PAGE);
  assert.deepEqual(warnings, []);
  assert.deepEqual(villages, [
    { id: 8001, template: '', active: false },
    { id: 8945, template: 'Classic', active: true },
    { id: 8946, template: 'Classic', active: false },
    { id: 8947, template: 'Resources', active: true },
  ]);
});

test('am_village: template dropdown read once, names matched exactly or without "(System)"', () => {
  const { templates } = parseAmVillages(PAGE);
  assert.deepEqual([...templates], [['Resources (System)', 12], ['Offensive (System)', 13], ['Classic', 40]]);
  assert.equal(templateId('Classic', templates), 40);
  assert.equal(templateId('Resources', templates), 12);
  assert.equal(templateId('Defensive', templates), null);
});

test('am_village: unclosed <option> tags keep their own names', () => {
  const { templates } = parseAmVillages('<select name="template"><option value="1">A<option value="2">B</select><table id="village_table"></table>');
  assert.deepEqual([...templates], [['A', 1], ['B', 2]]);
});

test('am_village: no table is a warning', () => {
  assert.equal(parseAmVillages('<html></html>').warnings.length, 1);
});

const step = (b, rel, abs) => `<tr class="sortable_row" data-building="${b}"><td><img src="x/${b}.webp"> <span class="level_relative">+${rel}</span> <span class="level_absolute">(Level ${abs})</span></td><td>21</td><td>52 points</td></tr>`;
const TEMPLATE = (farm) => `<html><body><h2>Edit template: Classic</h2>${farm}
<table id="template_queue">${step('main', 10, 10)}${step('barracks', 10, 10)}${step('main', 5, 15)}</table></body></html>`;
const farmSetting = (checked, value) => `<input type="checkbox" name="farm_upgrade_toggle"${checked ? ' checked="checked"' : ''}> Prioritise farm upgrade at:
<select name="population_upgrades"><option value="5">Less than 5% population available</option><option value="10"${value === 10 ? ' selected="selected"' : ''}>Less than 10% population available</option></select>`;

test('template: steps in order with their absolute levels; farm setting on at 10%', () => {
  assert.deepEqual(parseAmTemplate(TEMPLATE(farmSetting(true, 10))), {
    steps: [{ building: 'main', level: 10 }, { building: 'barracks', level: 10 }, { building: 'main', level: 15 }],
    farm: { on: true, pct: 10 },
    warnings: [],
  });
});

test('template: farm setting off, or missing', () => {
  assert.deepEqual(parseAmTemplate(TEMPLATE(farmSetting(false, 10))).farm, { on: false, pct: 0 });
  assert.deepEqual(parseAmTemplate(TEMPLATE('')).farm, { on: false, pct: 0 });
  assert.deepEqual(parseAmTemplate(TEMPLATE(farmSetting(true, null))).farm, { on: true, pct: 5 }, 'no selected option: the first');
});

test('template: no steps is a warning', () => {
  assert.equal(parseAmTemplate('<html></html>').warnings.length, 1);
});
