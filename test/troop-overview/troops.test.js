import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCombined, parseSupport } from '../../src/troop-overview/core/parse-units.js';
import { summary, groupStacks, popOf, fmt, matches } from '../../src/troop-overview/core/troops.js';

const fixture = (f) => readFileSync(new URL(`../fixtures/troop-overview/${f}`, import.meta.url), 'utf8');
const away = parseSupport(fixture('away-detail.html'));
const units = away.units;
const own = new Map(away.entries.map(([id, e]) => [id, e.village]));
const stacks = away.entries.flatMap(([, e]) => e.stacks);

test('popOf: farm space per unit (scout 2, light 4, ram 5, catapult 8, noble 100)', () => {
  assert.equal(popOf(units, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]), 1 + 1 + 1 + 2 + 4 + 6 + 5 + 8 + 10 + 100);
});

test('fmt: thousands dot', () => {
  assert.equal(fmt(7312), '7.312');
  assert.equal(fmt(1234567), '1.234.567');
  assert.equal(fmt(12), '12');
});

test('summary: sums own home / away / moving / total; received = in the village minus own', () => {
  const c = parseCombined(fixture('complete.html'));
  const v = c.entries.map(([, x]) => x);
  const s = summary(c.units, v);
  assert.deepEqual(s.home.counts, v[0].home.map((n, i) => n + v[1].home[i]));
  assert.equal(s.home.pop, popOf(c.units, s.home.counts));
  assert.deepEqual(s.received.counts, v[0].there.map((n, i) => n - v[0].home[i] + v[1].there[i] - v[1].home[i]));
});

test('groupStacks by player: one group per owner, biggest first; own villages are their own group (label "")', () => {
  const { groups, stacks: n } = groupStacks(stacks, { by: 'player', units, own });
  assert.equal(n, stacks.length);
  assert.deepEqual(groups.map((g) => g.label).sort(), ['', 'Player A', 'Player B', 'Player C', 'Player D'].sort());
  const c = groups.find((g) => g.label === 'Player C');
  assert.equal(c.stacks.length, 2);
  assert.equal(c.villages, 2);
  assert.deepEqual(c.link, { screen: 'info_player', id: 1000003 });
  for (let i = 1; i < groups.length; i++) assert.ok(groups[i - 1].pop >= groups[i].pop);
});

test('groupStacks by tribe: players of one tribe together', () => {
  const { groups } = groupStacks(stacks, { by: 'tribe', units, own });
  const tb = groups.find((g) => g.label === 'TB');
  assert.equal(tb.stacks.length, 3); // Player B once, Player C twice
  assert.equal(tb.sub, 'Tribe B');
});

test('groupStacks by own village: where it was sent from', () => {
  const { groups } = groupStacks(stacks, { by: 'own', units, own });
  assert.deepEqual(groups.map((g) => g.key).sort(), ['o2007', 'o2009']);
});

test('search: every word must match, over player, tribe, village and coordinates', () => {
  assert.equal(groupStacks(stacks, { by: 'player', units, own, query: 'player tc' }).stacks, 1); // Player D's tribe
  assert.equal(groupStacks(stacks, { by: 'player', units, own, query: 'tb' }).stacks, 3);
  const s = stacks.find((x) => x.owner?.name === 'Player A');
  assert.ok(matches(s, `${s.other.x}|${s.other.y}`, own));
  assert.ok(!matches(s, 'player tb', own));
});

test('unit filter: only stacks holding that unit', () => {
  const r = groupStacks(stacks, { by: 'player', units, own, unit: 'spear' });
  assert.ok(r.stacks > 0);
  for (const g of r.groups) for (const s of g.stacks) assert.ok(s.units[0] > 0);
});
