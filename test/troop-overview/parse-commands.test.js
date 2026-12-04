import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCommands, loadCommands, sumCommands, SHOW_ALL_CAP } from '../../src/troop-overview/core/parse-commands.js';

// Trimmed, anonymised slice of the user's real enc1 commands overview, type=return.
const fixture = readFileSync(new URL('../fixtures/troop-overview/commands-return.html', import.meta.url), 'utf8');

test('parseCommands: one command per row: id + type (first marker of the row) + units in header order', () => {
  const { commands, units, pageSize, warnings } = parseCommands(fixture);
  assert.deepEqual(units.map((u) => u.key), ['spear', 'sword', 'axe', 'spy', 'light', 'heavy', 'ram', 'catapult', 'knight', 'snob']);
  assert.deepEqual(commands.map((c) => c.type), ['back', 'back', 'other_back', 'return']);
  assert.deepEqual(commands[0], { id: 7000001, type: 'back', units: [8186, 8200, 0, 0, 0, 0, 0, 0, 0, 0] });
  assert.equal(pageSize, 25);
  assert.deepEqual(warnings, []);
});

test('parseCommands: no commands table (nothing returning) -> nothing, no warning', () => {
  assert.deepEqual(parseCommands('<div>nothing</div>').commands, []);
});

test('loadCommands: under the cap -> one request', async () => {
  const asked = [];
  const r = await loadCommands({ fetchPage: async (p) => (asked.push(p), fixture) });
  assert.deepEqual(asked, [-1]);
  assert.equal(r.commands.length, 4);
});

test('loadCommands: "show all" hit the 1000 cap -> also the 25-row pages after row 1000, each command once', async () => {
  const row = /<tr class="nowrap[\s\S]*?<\/tr>/.exec(fixture)[0];
  const rows = (from, n) => Array.from({ length: n }, (_, i) => row.replace(/data-command-id="\d+"/, `data-command-id="${from + i}"`)).join('');
  const nav = Array.from({ length: 42 }, (_, p) => `<a class='paged-nav-item' href="/game.php?screen=overview_villages&amp;mode=commands&amp;type=return&amp;page=${p}">[${p + 1}]</a>`).join('');
  const page = (body) => fixture.replace(/<div>[\s\S]*?<\/div>/, `<div>${nav}</div>`).replace(/<tr class="nowrap[\s\S]*<\/tr>/, body);
  const pages = { [-1]: page(rows(1, SHOW_ALL_CAP)), 40: page(rows(1001, 25)), 41: page(rows(1026, 10)) };
  const asked = [];
  const r = await loadCommands({ fetchPage: async (p) => (asked.push(p), pages[p] ?? page(rows(1, 25))) });
  assert.deepEqual(asked, [-1, 40, 41]);
  assert.equal(r.commands.length, 1035);
});

test('sumCommands: per type and in all, mapped to the unit order asked for', () => {
  const { commands, units } = parseCommands(fixture);
  const reversed = [...units].reverse();
  const s = sumCommands(commands, units, reversed);
  assert.equal(s.all[reversed.length - 1], commands.reduce((n, c) => n + c.units[0], 0)); // spears, now last
  assert.deepEqual(Object.keys(s.byType).sort(), ['back', 'other_back', 'return']);
});
