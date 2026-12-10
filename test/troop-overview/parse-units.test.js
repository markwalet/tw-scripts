import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCombined, parseSupport } from '../../src/troop-overview/core/parse-units.js';

// Trimmed, anonymised slices of the user's real enc1 troop overview (see the fixture headers).
const fixture = (f) => readFileSync(new URL(`../fixtures/troop-overview/${f}`, import.meta.url), 'utf8');
const KEYS = ['spear', 'sword', 'axe', 'spy', 'light', 'heavy', 'ram', 'catapult', 'knight', 'snob'];

test('parseCombined: units from the header images; per village own home / there / away / moving / total by row position', () => {
  const { entries, units, warnings } = parseCombined(fixture('complete.html'));
  assert.deepEqual(units.map((u) => u.key), KEYS);
  assert.equal(units[0].title, 'Spear fighter');
  assert.equal(entries.length, 2);
  const [id, v] = entries[0];
  assert.equal(id, 2007);
  assert.deepEqual({ name: v.name, x: v.x, y: v.y }, { name: 'Own village', x: 640, y: 220 });
  assert.deepEqual(v.home, [0, 0, 7312, 0, 3000, 0, 300, 0, 0, 0]);
  assert.deepEqual(v.there, v.home);
  assert.deepEqual(v.away, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(v.total, v.home);
  assert.deepEqual(warnings, []);
});

test('parseSupport (away_detail): one stack per row: recall id, own village, the other village, owner, tribe, distance, units', () => {
  const { entries, units, warnings } = parseSupport(fixture('away-detail.html'));
  assert.equal(units.length, 10);
  assert.deepEqual(entries.map(([id, e]) => [id, e.stacks.length]), [[2007, 0], [2008, 4], [2009, 2], [2006, 0]]);
  const s = entries[1][1].stacks[0];
  assert.deepEqual(s, {
    id: 5000001, at: 2008,
    other: { id: 2001, name: 'Village 2001', x: 582, y: 299 },
    owner: { id: 1000001, name: 'Player A' },
    tribe: { id: 1, tag: 'TA', name: 'Tribe A' },
    distance: 99,
    units: [485, 502, 0, 0, 0, 0, 0, 0, 0, 0],
  });
  assert.deepEqual(warnings, []);
});

test('parseSupport: support standing in one of your own villages has no owner (null)', () => {
  const stacks = parseSupport(fixture('away-detail.html')).entries.flatMap(([, e]) => e.stacks);
  const own = stacks.filter((s) => !s.owner);
  assert.equal(own.length, 1);
  assert.equal(own[0].other.name, 'Own village');
  assert.equal(own[0].tribe, null);
});

test('parseSupport: an owner without a tribe -> tribe null', () => {
  const html = fixture('away-detail.html').replace(/ \[<a [^>]*screen=info_ally[^>]*>[^<]*<\/a>\]/, '');
  const s = parseSupport(html).entries[1][1].stacks[0];
  assert.deepEqual(s.owner, { id: 1000001, name: 'Player A' });
  assert.equal(s.tribe, null);
});

test('parseSupport (support_detail): stacks standing in your villages, the other end is where they came from', () => {
  const { entries } = parseSupport(fixture('support-detail.html'));
  const stacks = entries.flatMap(([, e]) => e.stacks);
  assert.ok(stacks.length >= 1);
  for (const s of stacks) assert.ok(entries.some(([id]) => id === s.at));
});

test('no troop table -> a warning, nothing read', () => {
  assert.deepEqual(parseSupport('<html></html>').entries, []);
  assert.equal(parseCombined('<html></html>').warnings.length, 1);
});

test("parseSupport: the page's own recall form: action with csrf + support_type, submit name and TW's label", () => {
  assert.deepEqual(parseSupport(fixture('away-detail.html')).form, {
    action: '/game.php?village=2006&screen=overview_villages&mode=units&type=away_detail&action=command_back&support_type=own&h=0000abcd',
    submitName: 'submit_units_back',
    submitLabel: 'Withdraw',
  });
  const back = parseSupport(fixture('support-detail.html')).form;
  assert.match(back.action, /support_type=other/);
  assert.equal(back.submitLabel, 'Send back');
});

test('parseSupport: no recall form (or one that is not command_back) -> form null', () => {
  assert.equal(parseSupport(fixture('away-detail.html').replace('action=command_back', 'action=other')).form, null);
});
