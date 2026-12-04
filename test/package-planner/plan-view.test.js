import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planView, buildPlanView, balancePlanView, hm, hms } from '../../src/package-planner/core/plan-view.js';

const names = new Map([
  [1, { name: 'North', x: 500, y: 500 }],
  [2, { name: 'South', x: 500, y: 520 }],
  [3, { name: 'Full', x: 510, y: 500 }],
  [10, { name: 'Farm A', x: 501, y: 500 }],
  [11, { name: 'Farm B', x: 505, y: 500 }],
  [12, { name: 'Farm C', x: 500, y: 521 }],
]);

const plan = {
  packages: 5,
  perAcademy: [{ id: 1, packages: 2 }, { id: 2, packages: 1 }, { id: 3, packages: 2 }],
  transports: [
    { from: 10, to: 1, res: [28000, 30000, 0], merchants: 58, seconds: 100 },
    { from: 11, to: 1, res: [28000, 30000, 50000], merchants: 108, seconds: 500 },
    { from: 12, to: 2, res: [0, 0, 400], merchants: 1, seconds: 100 },
  ],
  merchants: 167,
  longestSeconds: 500,
  resourceHours: 0,
};

test('planView: one card per target that gets transports, soonest last arrival first', () => {
  const view = planView(plan, names);
  assert.deepEqual(view.cards, [
    {
      id: 2, name: 'South', x: 500, y: 520, packages: 1,
      res: { wood: 0, stone: 0, iron: 400 }, sources: 1, merchants: 1,
      lastArrivalSeconds: 100, farthest: { id: 12, name: 'Farm C', x: 500, y: 521 },
    },
    {
      id: 1, name: 'North', x: 500, y: 500, packages: 2,
      res: { wood: 56000, stone: 60000, iron: 50000 }, sources: 2, merchants: 166,
      lastArrivalSeconds: 500, farthest: { id: 11, name: 'Farm B', x: 505, y: 500 },
    },
  ]);
});

test('planView: summary counts every package, also those that need no transport', () => {
  const view = planView(plan, names);
  assert.deepEqual(view.summary, { packages: 5, storableNow: 0, fromTransports: 5, lastArrivalSeconds: 500, cards: 2, sent: 0 });
});

test('planView: splits the total into storable now and what the transports add', () => {
  // The solver total counts packages the academies could already store without transports.
  const view = planView({ ...plan, packages: 71 }, names, 17);
  assert.equal(view.summary.packages, 71);
  assert.equal(view.summary.storableNow, 17);
  assert.equal(view.summary.fromTransports, 54);
});

test('planView: a noble target caps the plan below what is storable already -> split never exceeds the total', () => {
  // 40 storable without new transports, but the target needs only 12: the solver plans 12.
  const view = planView({ ...plan, packages: 12 }, names, 40);
  assert.equal(view.summary.packages, 12);
  assert.equal(view.summary.storableNow, 12);
  assert.equal(view.summary.fromTransports, 0);
});

test('planView: empty plan -> no cards, nothing to wait for', () => {
  const view = planView({ packages: 0, perAcademy: [], transports: [], merchants: 0, longestSeconds: 0, resourceHours: 0 }, names);
  assert.deepEqual(view, { summary: { packages: 0, storableNow: 0, fromTransports: 0, lastArrivalSeconds: 0, cards: 0, sent: 0 }, cards: [] });
});

test('hm / hms: durations the way the game shows them (h:mm cuts the seconds off)', () => {
  assert.equal(hms(100), '0:01:40');
  assert.equal(hms(1393), '0:23:13');
  assert.equal(hm(1393), '0:23');
  assert.equal(hm(3600), '1:00');
  assert.equal(hm(36059), '10:00');
  assert.equal(hms(90061), '25:01:01');
});

test('buildPlanView: villages below the target counted per reason, most actionable first', () => {
  const target = (id, why) => ({ id, before: 0, after: why ? 600 : 3600, free: 0, steps: 1, reached: !why, why });
  const plan = {
    targets: [target(1, null), target(2, 'done'), target(3, 'short'), target(4, 'done'), target(5, 'farm')],
    reached: 1, reachedBefore: 0, transports: [], merchants: 0, longestSeconds: 0, resourceHours: 0,
  };
  const { summary } = buildPlanView(plan, new Map(), new Map());
  assert.deepEqual(summary.below, [['short', 1], ['farm', 1], ['done', 2]]);
  assert.equal(summary.managed, 5);
});

test('balance view: cards per receiver with when it is full, villages still filling up named per reason', () => {
  const plan = {
    atRisk: [
      { id: 10, before: 3600, after: 40000, why: null },
      { id: 11, before: 600, after: 1800, why: 'merchants' },
      { id: 12, before: 0, after: 900, why: 'merchants' },
      { id: 3, before: 100, after: 200, why: 'account' },
    ],
    receivers: [{ id: 1, before: 90000, after: 50000 }],
    fixed: 1,
    accountSeconds: [100000, 20000, Infinity],
    transports: [{ from: 10, to: 1, res: [0, 5000, 0], merchants: 5, seconds: 360 }, { from: 11, to: 1, res: [0, 3000, 0], merchants: 3, seconds: 1800 }],
    merchants: 8, longestSeconds: 1800, resourceHours: 2,
  };
  const v = balancePlanView(plan, names);
  assert.deepEqual(v.cards.map((c) => [c.id, c.balance, c.res.stone, c.sources]), [[1, { before: 90000, after: 50000 }, 8000, 2]]);
  assert.deepEqual(v.summary.below, [['merchants', ['Farm C', 'Farm B']], ['account', ['Full']]], 'most actionable first, soonest full first');
  assert.deepEqual([v.summary.atRisk, v.summary.fixed, v.summary.lastArrivalSeconds], [4, 1, 1800]);
});
