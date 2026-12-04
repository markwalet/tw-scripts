import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCombined, parseSupport } from '../../src/troop-overview/core/parse-units.js';
import { summary, groupStacks, popOf, fmt, matches, villagesOf, afterRecall, farmSpace } from '../../src/troop-overview/core/troops.js';
import { recallFields, recallOutcome } from '../../src/troop-overview/core/recall.js';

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

test('summary: own support from the stacks; received = only other players', () => {
  const c = parseCombined(fixture('complete.html'));
  const v = c.entries.map(([, x]) => x);
  const inn = parseSupport(fixture('support-detail.html')).entries.flatMap(([, e]) => e.stacks);
  const s = summary(c.units, v, stacks, inn);
  assert.deepEqual(s.home.counts, v[0].home.map((n, i) => n + v[1].home[i]));
  assert.deepEqual(s.ownVillages.counts, stacks.filter((x) => !x.owner).reduce((a, x) => a.map((n, i) => n + x.units[i]), c.units.map(() => 0)));
  // The fixture's support in own villages all comes from own villages: nothing received.
  assert.ok(inn.length > 0 && inn.every((x) => !x.owner));
  assert.equal(s.received.pop, 0);
});

test("summary: the overview's total row counts own-to-own support twice; ours does not", () => {
  const units = [{ key: 'spear', img: '', title: '' }];
  const village = (id, home, away, total) => ({ id, name: '', x: 0, y: 0, home: [home], there: [home], away: [away], moving: [0], total: [total] });
  // 100 spears of village 1 stand in village 2: TW shows them outside at 1 AND in 2's total.
  const vs = [village(1, 0, 100, 100), village(2, 50, 0, 150)];
  const out = [{ id: 9, at: 1, other: { id: 2, name: '', x: 0, y: 0 }, owner: null, tribe: null, distance: 1, units: [100] }];
  const s = summary(units, vs, out, []);
  assert.deepEqual([s.home.pop, s.ownVillages.pop, s.others.pop, s.total.pop], [50, 100, 0, 150]);
  assert.equal(s.total.pop, s.home.pop + s.ownVillages.pop + s.others.pop + s.going.pop + s.returning.pop);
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
  assert.deepEqual(groups.map((g) => g.key).sort(), ['o2008', 'o2009']);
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

test('summary: in transit splits into on the way + returning (returning never more than in transit)', () => {
  const units = [{ key: 'spear', img: '', title: '' }, { key: 'axe', img: '', title: '' }];
  const v = { id: 1, name: '', x: 0, y: 0, home: [0, 0], there: [0, 0], away: [0, 0], moving: [100, 50], total: [100, 50] };
  const s = summary(units, [v], [], [], [30, 80]); // 80 axes back: read a moment after 50 were in transit
  assert.deepEqual([s.going.counts, s.returning.counts], [[70, 0], [30, 50]]);
  assert.deepEqual(s.total.counts, [100, 50]);
  assert.deepEqual(summary(units, [v], [], []).going.counts, [100, 50]); // nothing read: all on the way
});

test('villagesOf: one row per village on the other end, its stacks summed, biggest first', () => {
  const c = stacks.filter((x) => x.owner?.name === 'Player C');
  const twice = [...c, { ...c[0], id: 1, at: 1 }]; // a second own village supporting the same village
  const rows = villagesOf(twice, units);
  assert.equal(rows.length, 2);
  const top = rows.find((r) => r.other.id === c[0].other.id);
  assert.equal(top.stacks.length, 2);
  assert.deepEqual(top.counts, c[0].units.map((n) => n * 2));
  assert.ok(rows[0].pop >= rows[1].pop);
});

test('afterRecall: recalled support goes from outside to in transit; sent back support leaves received', () => {
  const s = { home: { counts: [0], pop: 0 }, ownVillages: { counts: [10], pop: 10 }, others: { counts: [100], pop: 100 }, going: { counts: [3], pop: 3 }, returning: { counts: [2], pop: 2 }, total: { counts: [115], pop: 115 }, received: { counts: [40], pop: 40 } };
  const u = [{ key: 'spear', img: '', title: '' }];
  const mine = { owner: null, units: [10] };
  const theirs = { owner: { id: 1, name: 'A' }, units: [30] };
  const r = afterRecall(u, s, [mine, theirs], 'out');
  assert.deepEqual([r.ownVillages.pop, r.others.pop, r.going.pop, r.returning.pop, r.total.pop], [0, 70, 3, 42, 115]);
  assert.equal(afterRecall(u, s, [theirs], 'in').received.pop, 10);
  // Own-to-own support sent back from the other tab: still own troops going home.
  const back = afterRecall(u, s, [mine], 'in');
  assert.deepEqual([back.ownVillages.pop, back.returning.pop, back.received.pop, back.total.pop], [0, 12, 40, 115]);
});

const form = parseSupport(fixture('away-detail.html')).form;

test("recallFields: the game's own form: units_back[<own village>][] = stack id per stack, then its submit button", () => {
  const two = stacks.slice(0, 2);
  assert.deepEqual(recallFields(form, two), [
    [`units_back[${two[0].at}][]`, String(two[0].id)],
    [`units_back[${two[1].at}][]`, String(two[1].id)],
    ['submit_units_back', 'Withdraw'],
  ]);
});

test('recallOutcome: the game redirected (as after its own button) -> ok, without reading a page', () => {
  assert.deepEqual(recallOutcome({ status: 0, redirected: true, html: '' }, stacks), { ok: true });
});

test('recallOutcome: the answer is the troop overview without those stacks -> ok', () => {
  const html = fixture('away-detail.html');
  const gone = stacks.slice(0, 1);
  const without = html.replace(new RegExp(`value="${gone[0].id}"`), 'value="0"');
  assert.deepEqual(recallOutcome({ status: 200, html: without }, gone), { ok: true });
});

test('recallOutcome: still listed / error box / not the overview / HTTP error -> not ok, with why', () => {
  const html = fixture('away-detail.html');
  assert.deepEqual(recallOutcome({ status: 200, html }, stacks.slice(0, 1)), { ok: false, reason: 'still' });
  assert.deepEqual(recallOutcome({ status: 200, html: `<div class="error_box">\n  <b>Not</b> possible\n</div>${html}` }, stacks), { ok: false, reason: 'game', message: 'Not possible' });
  assert.deepEqual(recallOutcome({ status: 200, html: '<html>bot protection</html>' }, stacks), { ok: false, reason: 'unknown' });
  assert.deepEqual(recallOutcome({ status: 503, html: '' }, stacks), { ok: false, reason: 'http', message: 'HTTP 503' });
});

test('farmSpace: used / max / free over the villages; full = no space left; most free first', () => {
  const v = (id, used, max) => ({ id, name: `V${id}`, x: id, y: id, pop: { used, max } });
  const f = farmSpace([v(1, 24000, 24000), v(2, 20000, 24000), v(3, 23000, 24000), { id: 4, name: 'V4', x: 4, y: 4, pop: null }]);
  assert.deepEqual({ used: f.used, max: f.max, free: f.free, full: f.full, villages: f.villages }, { used: 67000, max: 72000, free: 5000, full: 1, villages: 3 });
  assert.deepEqual(f.most.map((m) => [m.place.id, m.free]), [[2, 4000], [3, 1000]]);
});
