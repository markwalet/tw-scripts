import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBuildingInfo } from '../../src/package-planner/core/building-info.js';
import { buildChain } from '../../src/package-planner/core/build-chain.js';

const { info } = parseBuildingInfo(readFileSync(new URL('../fixtures/package-planner/building-info.xml', import.meta.url), 'utf8'));

// The user's enc1 village 075 (2026-11-21) and its "Classic" template's final levels.
const LEVELS_075 = { main: 23, barracks: 25, stable: 20, garage: 2, snob: 2, smith: 20, place: 1, statue: 1, market: 16, wood: 30, stone: 30, iron: 30, farm: 29, storage: 30, hide: 2, wall: 20 };
const CLASSIC = [['main', 24], ['barracks', 25], ['stable', 20], ['garage', 2], ['snob', 2], ['smith', 20], ['place', 1], ['statue', 1], ['market', 16], ['wood', 30], ['stone', 30], ['iron', 30], ['farm', 30], ['storage', 30], ['hide', 2], ['wall', 20]]
  .map(([building, level]) => ({ building, level }));
const template = (steps, farm = { on: true, pct: 10 }) => ({ steps, farm });
const base = { levels: LEVELS_075, queue: [], pop: { used: 20476, max: 20476 }, storage: 400000, info, horizonSeconds: 3600 };
const brief = (r) => r.steps.map((s) => `${s.building} ${s.level}`);

test('village 075: farm full, so the farm (6:17:56) comes before HQ 24, as on the HQ page', () => {
  const r = buildChain({ ...base, template: template(CLASSIC), horizonSeconds: 10 * 3600 });
  assert.deepEqual(brief(r), ['farm 30', 'main 24']);
  assert.deepEqual(r.steps.map((s) => s.seconds), [22676, 5980]);
  assert.deepEqual(r.steps[0].cost, [90692, 125517, 48331]);
  assert.equal(r.end, 'done');
});

test('stops at the step that reaches the horizon (that step included)', () => {
  const r = buildChain({ ...base, template: template(CLASSIC) });
  assert.deepEqual(brief(r), ['farm 30'], '6:17 is past 1:00 already');
  assert.equal(r.end, 'horizon');
});

test('a step needing more population than a level-30 farm leaves ends the chain', () => {
  const r = buildChain({ ...base, levels: { ...LEVELS_075, farm: 30 }, pop: { used: 24000, max: 24000 }, template: template(CLASSIC) });
  assert.deepEqual(r.steps, []);
  assert.equal(r.end, 'farm');
});

test('farm rule (a): free population below N% builds the farm first; setting off does not', () => {
  const steps = [{ building: 'market', level: 17 }];
  const pop = { used: 19000, max: 20476 }; // 1476 free = 7.2%
  assert.deepEqual(brief(buildChain({ ...base, pop, template: template(steps), horizonSeconds: 10 * 3600 })), ['farm 30', 'market 17']);
  assert.deepEqual(brief(buildChain({ ...base, pop, template: template(steps, { on: false, pct: 0 }) })), ['market 17']);
  assert.deepEqual(brief(buildChain({ ...base, pop, template: template(steps, { on: true, pct: 5 }) })), ['market 17']);
});

test('the queue counts: its steps raise the levels and their time comes first', () => {
  const steps = [{ building: 'market', level: 19 }];
  const r = buildChain({ ...base, pop: null, queue: ['market'], template: template(steps), horizonSeconds: 10 * 3600 });
  assert.deepEqual(brief(r), ['market 18', 'market 19'], 'market 17 is queued');
  assert.equal(r.queueSeconds, 5044, 'market 17 at HQ 23: 1:24:04');
});

test('a queue already past the horizon needs no steps', () => {
  const r = buildChain({ ...base, queue: ['farm'], template: template(CLASSIC) });
  assert.deepEqual(r.steps, []);
  assert.equal(r.end, 'horizon');
});

test('without population (column missing) the farm rule is off', () => {
  const r = buildChain({ ...base, pop: null, template: template(CLASSIC), horizonSeconds: 10 * 3600 });
  assert.deepEqual(brief(r), ['main 24', 'farm 30']);
});

test('HQ steps speed up the steps after them', () => {
  const levels = { ...LEVELS_075, main: 10, market: 10 };
  const r = buildChain({ ...base, levels, pop: null, template: template([{ building: 'main', level: 11 }, { building: 'market', level: 11 }]) });
  assert.equal(r.steps[1].seconds, Math.round(750 * 1.2 ** 10 * 1.05 ** -11 * 0.994718));
});

test('a step costing more than the warehouse holds ends the chain', () => {
  // HQ 24 needs at most 21371: fits; farm 30 needs 90692 wood: no.
  const r = buildChain({ ...base, pop: null, storage: 50000, template: template(CLASSIC), horizonSeconds: 10 * 3600 });
  assert.deepEqual(brief(r), ['main 24']);
  assert.equal(r.end, 'storage');
});

test('rows at or below the current level are skipped; levels above the maximum are capped', () => {
  const r = buildChain({ ...base, pop: null, template: template([{ building: 'market', level: 10 }, { building: 'hide', level: 99 }]), horizonSeconds: 100 * 3600 });
  assert.deepEqual(brief(r), ['hide 3', 'hide 4', 'hide 5', 'hide 6', 'hide 7', 'hide 8', 'hide 9', 'hide 10']);
  assert.equal(r.end, 'done');
});

test('a building the world config does not know ends the chain', () => {
  const r = buildChain({ ...base, pop: null, template: template([{ building: 'church', level: 1 }]) });
  assert.equal(r.end, 'unknown');
});
