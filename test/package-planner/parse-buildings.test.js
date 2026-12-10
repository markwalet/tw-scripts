import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBuildings, buildingsEntries } from '../../src/package-planner/core/parse-buildings.js';

// Trimmed from the user's real enc1 Buildings overview: same 5 villages as prod.html.
// Academy level 0 renders as <span class="hidden">0</span>.
const fixture = readFileSync(new URL('../fixtures/package-planner/buildings.html', import.meta.url), 'utf8');

test('parseBuildings: academy level per village id, including level 0', () => {
  const { levels } = parseBuildings(fixture);
  assert.deepEqual([...levels.entries()], [
    [101, 2],
    [102, 2],
    [103, 2],
    [104, 0],
    [105, 3],
  ]);
});

test('parseBuildings: timber camp, clay pit and iron mine level per village id', () => {
  const { mines } = parseBuildings(fixture);
  assert.deepEqual([...mines.entries()], [
    [101, [30, 30, 30]],
    [102, [30, 30, 30]],
    [103, [28, 29, 26]],
    [104, [25, 25, 25]],
    [105, [30, 30, 30]],
  ]);
});

test('parseBuildings: a row without mine cells has no mine levels (no guess)', () => {
  const html = fixture.replace('<td class="upgrade_building b_iron">26</td>', '');
  const { mines } = parseBuildings(html);
  assert.equal(mines.has(103), false);
  assert.equal(mines.has(102), true);
});

const LEVELS_103 = { main: 22, barracks: 15, stable: 10, garage: 2, snob: 2, smith: 20, place: 1, statue: 1, market: 13, wood: 28, stone: 29, iron: 26, farm: 25, storage: 24, hide: 1, wall: 13 };

test('buildingsEntries: academy and mine levels, every level and the queue per village, in loadOverview shape', () => {
  const { entries } = buildingsEntries(fixture);
  assert.deepEqual(entries[2], [103, { academy: 2, mines: [28, 29, 26], levels: LEVELS_103, queue: [], queueEnd: null }]);
});

test('parseBuildings: every b_<building> level, whatever buildings the world has', () => {
  const html = fixture.replace('<td class="upgrade_building b_wall">13</td>', '<td class="upgrade_building b_wall">13</td><td class="upgrade_building b_church">1</td>');
  assert.deepEqual(parseBuildings(html).all.get(103), { ...LEVELS_103, church: 1 });
});

test('parseBuildings: queued steps from the queue icons, in order (file name = building)', () => {
  const icon = (src) => `<div class="queue_icon"><img src="${src}" title="x - today at 21:32"></div>`;
  const cdn = 'https://dsen.innogamescdn.com/asset/c2e59f13/graphic/buildings';
  // The queue is the row's last (empty) cell.
  const html = fixture.replace(/(<tr id="v_103"[\s\S]*?b_wall">13<\/td>\s*<td>)/, `$1${icon(`${cdn}/main.webp`)}${icon(`${cdn}/farm.png?1`)}${icon('./buildings_files/main(1).webp')}`);
  assert.deepEqual(parseBuildings(html).queue.get(103), ['main', 'farm', 'main']);
  assert.deepEqual(parseBuildings(html).queue.get(102), []);
});

test('parseBuildings: the queue ends at the last step\'s tooltip time (digits only, any language)', () => {
  const cdn = 'https://dsen.innogamescdn.com/asset/c2e59f13/graphic';
  // A cancel icon next to the building image, as the overview shows a red x on each step.
  const icon = (b, tip, attr = 'title') => `<div class="queue_icon"><img src="${cdn}/delete_small.png"><img src="${cdn}/buildings/${b}.webp" ${attr}="${tip}"></div>`;
  const put = (cells) => fixture.replace(/(<tr id="v_103"[\s\S]*?b_wall">13<\/td>\s*<td>)/, `$1${cells}`);
  const p = parseBuildings(put(icon('storage', 'Warehouse - today at 12:01') + icon('main', 'Headquarters - today at 13:09')));
  assert.deepEqual(p.queue.get(103), ['storage', 'main']);
  assert.equal(p.queueEnd.get(103), 13 * 3600 + 9 * 60);
  assert.equal(parseBuildings(put(icon('farm', 'Bauernhof - morgen um 01:15', 'data-title'))).queueEnd.get(103), 75 * 60, 'German, data-title');
  assert.equal(parseBuildings(put(icon('farm', 'Farm - on 24.11. at 06:05:30'))).queueEnd.get(103), 6 * 3600 + 5 * 60 + 30, 'a date and seconds');
  assert.equal(parseBuildings(put(icon('farm', ''))).queueEnd.get(103), null, 'no tooltip: unreadable');
  assert.equal(p.queueEnd.get(102), null, 'no queue');
});

test('parseBuildings: header village count, no warnings on the real layout', () => {
  const page = parseBuildings(fixture);
  assert.equal(page.expectedCount, 5);
  assert.deepEqual(page.warnings, []);
});

test('parseBuildings: rows without an academy cell are reported, not guessed', () => {
  const html = fixture.replace('<td class="upgrade_building b_snob">3</td>', '');
  const page = parseBuildings(html);
  assert.equal(page.levels.has(105), false);
  assert.match(page.warnings.join('\n'), /1 of 5 rows .*academy/);
});

test('parseBuildings: no buildings table -> warning', () => {
  const page = parseBuildings('<table class="vis"><tr><td>x</td></tr></table>');
  assert.equal(page.levels.size, 0);
  assert.match(page.warnings[0], /buildings table not found/);
});

test('parseBuildings: the game\'s own building names from the column headers (any language)', () => {
  const { names } = parseBuildings(fixture);
  assert.equal(names.get('main'), 'Headquarters');
  assert.equal(names.get('garage'), 'Workshop');
  assert.equal(names.get('hide'), 'Hiding place');
  assert.equal(names.size, 16);
  // Live pages carry title= until TW's tooltips move it to data-title.
  const live = parseBuildings(fixture.replace('data-title="Academy"', 'title="Adelshoeve"'));
  assert.equal(live.names.get('snob'), 'Adelshoeve');
});
