import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveBuild, BUILD_DEFAULTS } from '../../src/package-planner/core/build-solver.js';
import { academyDense } from './fixtures/academy-dense.js';

const village = (id, x, y, res, merchants = 100, extra = {}) => ({ id, x, y, res, merchants, storage: 400000, ...extra });
/** An AM village: its steps as [wood, clay, iron, minutes]. */
const target = (id, x, y, res, steps, extra = {}) => village(id, x, y, res, 0, {
  build: { queueSeconds: 0, steps: steps.map(([w, s, i, min]) => ({ cost: [w, s, i], seconds: min * 60 })) }, ...extra,
});

/**
 * Checks a build plan against the model: sources ship what they have (above reserve, and a
 * target only what its own planned steps don't need) with the merchants they have; every
 * target receives what its planned steps need; trips within the max travel time.
 */
function verify(world, options, plan) {
  const o = { ...BUILD_DEFAULTS, ...options };
  const errors = [];
  const out = new Map();
  const into = new Map();
  for (const t of plan.transports) {
    if (t.seconds > o.maxTravelSeconds) errors.push(`trip ${t.from}->${t.to} too long`);
    const sent = out.get(t.from) ?? { res: [0, 0, 0], merchants: 0 };
    t.res.forEach((x, k) => { sent.res[k] += x; });
    sent.merchants += t.merchants;
    out.set(t.from, sent);
    const got = into.get(t.to) ?? [0, 0, 0];
    t.res.forEach((x, k) => { got[k] += x; });
    into.set(t.to, got);
    if (t.merchants !== Math.ceil((t.res[0] + t.res[1] + t.res[2]) / o.merchantCapacity)) errors.push(`merchants ${t.from}->${t.to}`);
  }
  const planned = new Map(plan.targets.map((p) => [p.id, p.steps]));
  /** What a village's planned steps need from what it holds (no production credit here). */
  const ownNeed = (v) => {
    const need = [0, 0, 0];
    if (v.build) for (const st of v.build.steps.slice(0, planned.get(v.id) ?? 0)) st.cost.forEach((x, k) => { need[k] += x; });
    return need;
  };
  for (const v of world.villages) {
    const sent = out.get(v.id);
    const need = o.countProduction ? [0, 0, 0] : ownNeed(v);
    const got = into.get(v.id) ?? [0, 0, 0];
    const held = v.res.map((x, k) => x + (v.inflight?.[k] ?? 0));
    if (sent) {
      if (sent.merchants > v.merchants - o.keepMerchants) errors.push(`${v.id} uses ${sent.merchants} merchants`);
      sent.res.forEach((x, k) => { if (x > 0 && x > v.res[k] - Math.max(o.reserve[k], need[k] - got[k] - (held[k] - v.res[k]))) errors.push(`${v.id} ships too much of ${k}`); });
    }
    if (v.build && !o.countProduction) need.forEach((x, k) => { if (held[k] - (sent?.res[k] ?? 0) + got[k] < x) errors.push(`${v.id} short of ${k}`); });
    // Warehouse: what it holds, plus the delivery, plus its production until the farthest
    // delivery arrives, fits the warehouse minus the buffer.
    const trip = Math.max(0, ...plan.transports.filter((t) => t.to === v.id).map((t) => t.seconds));
    got.forEach((x, k) => {
      const prod = v.production?.[k] ?? 0;
      if (x > 0 && Math.min(held[k], v.storage) + x + (prod * trip) / 3600 > Math.floor(v.storage * (1 - o.bufferPct / 100)) + 1e-6) errors.push(`${v.id} overfills ${k}`);
    });
  }
  return errors;
}

function solveValid(world, options = {}) {
  const plan = solveBuild(world, options);
  assert.deepEqual(verify(world, options, plan), []);
  return plan;
}

test('one source covers two empty AM villages for an hour, exact amounts', () => {
  const world = { villages: [
    village(1, 500, 500, [100000, 100000, 100000]),
    target(2, 501, 500, [0, 0, 0], [[3000, 3000, 3000, 30], [3000, 3000, 3000, 30]]),
    target(3, 499, 500, [0, 0, 0], [[2000, 2500, 1500, 60]]),
  ] };
  const plan = solveValid(world);
  assert.equal(plan.reached, 2);
  assert.equal(plan.reachedBefore, 0);
  assert.deepEqual(plan.targets, [
    { id: 2, before: 0, after: 3600, free: 0, steps: 2, reached: true, why: null },
    { id: 3, before: 0, after: 3600, free: 0, steps: 1, reached: true, why: null },
  ]);
  assert.deepEqual(plan.transports.map((t) => [t.to, t.res, t.merchants]).sort(), [[2, [6000, 6000, 6000], 18], [3, [2000, 2500, 1500], 6]]);
});

test('scarce resources: the lowest covered village goes first, one step each (no starvation)', () => {
  // Enough for 3 of the 4 steps: each village gets its first step before any gets a second.
  const step = [10000, 10000, 10000, 20];
  const world = { villages: [
    village(1, 500, 500, [30000, 30000, 30000]),
    target(2, 501, 500, [0, 0, 0], [step, step, step]),
    target(3, 499, 500, [0, 0, 0], [step, step, step]),
  ] };
  const plan = solveValid(world);
  assert.deepEqual(plan.targets.map((p) => p.steps).sort(), [1, 2]);
});

test('a village pays its own steps first and only exports what they leave', () => {
  const world = { villages: [
    target(1, 500, 500, [50000, 50000, 50000], [[20000, 20000, 20000, 60]], { merchants: 100 }),
    target(2, 501, 500, [0, 0, 0], [[10000, 10000, 10000, 60]]),
  ] };
  const plan = solveValid(world);
  assert.deepEqual(plan.targets, [
    { id: 1, before: 3600, after: 3600, free: 1, steps: 1, reached: true, why: null },
    { id: 2, before: 0, after: 3600, free: 0, steps: 1, reached: true, why: null },
  ]);
  assert.deepEqual(plan.transports, [{ from: 1, to: 2, res: [10000, 10000, 10000], merchants: 30, seconds: 360 }]);
});

test('a step no source can reach ends that chain; the others still get theirs', () => {
  const world = { villages: [
    village(1, 500, 500, [100000, 100000, 100000]),
    target(2, 501, 500, [0, 0, 0], [[1000, 1000, 1000, 60]]),
    target(3, 600, 600, [0, 0, 0], [[1000, 1000, 1000, 60]]),
  ] };
  const plan = solveValid(world, { maxTravelSeconds: 3600 });
  assert.deepEqual(plan.targets.map((p) => [p.id, p.steps]), [[2, 1], [3, 0]]);
});

test('merchants are a hard limit', () => {
  const world = { villages: [
    village(1, 500, 500, [100000, 100000, 100000], 10),
    target(2, 501, 500, [0, 0, 0], [[3000, 3000, 3000, 30], [3000, 3000, 3000, 30]]),
  ] };
  const plan = solveValid(world);
  assert.equal(plan.targets[0].steps, 1, '9 merchants for the first step, the second needs 9 more');
});

test('production counts until the nearest trip could arrive (setting on), not until the step is due', () => {
  // 6000/h each, nearest sender 6 min away: 600 of each by then. The second step is due
  // after 30 min, but only those 6 min count.
  const world = { villages: [
    village(1, 500, 500, [100000, 100000, 100000]),
    target(2, 501, 500, [0, 0, 0], [[3000, 3000, 3000, 30], [3000, 3000, 3000, 30]], { production: [6000, 6000, 6000] }),
  ] };
  assert.deepEqual(solveValid(world, { countProduction: true }).transports[0].res, [5400, 5400, 5400]);
  assert.deepEqual(solveValid(world, { countProduction: false }).transports[0].res, [6000, 6000, 6000]);
});

test('a village below the target keeps what its own steps need, even the ones it cannot pay yet', () => {
  // 2 is short of clay (no clay anywhere): its wood stays home for its own step, so 3 gets
  // nothing from it. Its surplus beyond that step may go.
  const world = { villages: [
    target(2, 500, 500, [26000, 0, 0], [[20000, 20000, 0, 90]], { merchants: 100 }),
    target(3, 501, 500, [0, 0, 0], [[5000, 0, 0, 90]]),
  ] };
  const plan = solveValid(world);
  assert.equal(plan.targets.find((p) => p.id === 2).why, 'short');
  assert.deepEqual(plan.transports.map((t) => [t.from, t.to, t.res]), [[2, 3, [5000, 0, 0]]], 'only its 6000 surplus can go: 5000 of it');
  world.villages[0].res = [20000, 0, 0];
  assert.equal(solveValid(world).transports.length, 0, 'no surplus: nothing leaves');
});

test('a village waiting for its warehouse keeps what its next step needs', () => {
  // Village 165 on enc1 (2026-11-26): warehouse 62305 with level 22 queued; Clay pit 30
  // needs 66561 wood, more than it holds now. It got nothing (right) but shipped its own
  // wood, clay and iron to its neighbours (wrong).
  const world = { villages: [
    target(165, 511, 407, [5971, 34306, 2968], [[66561, 45666, 20478, 297]], { storage: 62305, merchants: 14, production: [4464, 8171, 2837] }),
    target(164, 510, 407, [0, 0, 0], [[20000, 20000, 20000, 300]]),
  ] };
  const plan = solveValid(world, { countProduction: true, bufferPct: 2 });
  assert.equal(plan.targets.find((p) => p.id === 165).why, 'storage');
  assert.deepEqual(plan.transports.filter((t) => t.from === 165), [], 'nothing leaves 165');
});

test('a receiver ships its surplus only when no other sender can', () => {
  // 2 (a receiver, 1 field away) has 50000 wood beyond its own step; 1 (no receiver) is
  // 10 fields away. 3's wood comes from 1; only when 1 has none does 2 send.
  const world = (far) => ({ villages: [
    village(1, 510, 500, [far, 0, 0]),
    target(2, 501, 500, [55000, 0, 0], [[5000, 0, 0, 300]], { merchants: 100 }),
    target(3, 500, 500, [0, 0, 0], [[8000, 0, 0, 300]]),
  ] });
  assert.deepEqual(solveValid(world(100000)).transports.map((t) => [t.from, t.to, t.res]), [[1, 3, [8000, 0, 0]]]);
  assert.deepEqual(solveValid(world(0)).transports.map((t) => [t.from, t.to, t.res]), [[2, 3, [8000, 0, 0]]]);
});

test('warehouse margin: a far sender does not block a step a near one can bring in time', () => {
  // Warehouse 30000, no buffer; the step needs 25000 wood, 20000 at home; 3600/h wood.
  // Room for 5000 s of production: the 1-field sender (360 s) may bring it, the 20-field
  // one (7200 s) may not. Village 173 on enc1 (2026-11-26) got nothing: the margin was the
  // longest candidate trip.
  const world = (near) => ({ villages: [
    village(1, 501, 500, [near, 0, 0]),
    village(2, 520, 500, [100000, 100000, 100000]),
    target(3, 500, 500, [20000, 0, 0], [[25000, 0, 0, 90]], { storage: 30000, production: [3600, 0, 0] }),
  ] });
  const ok = solveValid(world(10000), { bufferPct: 0 });
  assert.equal(ok.targets[0].reached, true);
  assert.deepEqual(ok.transports.map((t) => [t.from, t.res]), [[1, [5000, 0, 0]]]);
  const short = solveValid(world(3000), { bufferPct: 0 });
  assert.equal(short.targets[0].reached, false, 'the near one has too little, the far one would overfill');
  assert.equal(short.transports.length, 0);
  assert.equal(short.targets[0].why, 'short');
});

test('a shortfall the village produces within a minute is no transport', () => {
  // 6000/h = 100 a minute: 80 short of each is no transport, 150 short is.
  const world = (short) => ({ villages: [
    village(1, 500, 500, [100000, 100000, 100000]),
    target(2, 500.1, 500, [3000 - short, 3000 - short, 3000 - short], [[3000, 3000, 3000, 30]], { production: [6000, 6000, 6000] }),
  ] });
  assert.equal(solveValid(world(80), { countProduction: true }).transports.length, 0);
  assert.equal(solveValid(world(150), { countProduction: true }).transports.length, 1);
  assert.equal(solveValid(world(80), { countProduction: false }).transports.length, 1, 'setting off: no grace');
});

test('a village short now gets resources even when its production would catch up before its queue ends', () => {
  // Village 046 on enc1: queue ends in 17:51, the stable needs 2826 more wood and clay,
  // 9600/h production makes that in time (to the second). The nearest sender is 3 min away.
  const world = { villages: [
    village(1, 500, 500, [100000, 100000, 100000]),
    target(2, 500.5, 500, [10904, 13125, 45257], [[13730, 15951, 13221, 225]], { production: [9600, 9600, 9600] }),
  ] };
  world.villages[1].build.queueSeconds = 1071;
  const plan = solveValid(world, { countProduction: true });
  assert.equal(plan.targets[0].free, 0, 'not paid by its own stock');
  assert.equal(plan.targets[0].steps, 1);
  // 3 min of 9600/h = 480: 2346 more of wood and clay, whole loads.
  assert.deepEqual(plan.transports[0].res, [2346, 2346, 0]);
});

test('steps that do not fit the warehouse (buffer + production margin) are not planned', () => {
  const world = { villages: [
    village(1, 500, 500, [100000, 100000, 100000], 1000),
    target(2, 501, 500, [0, 0, 0], [[30000, 30000, 30000, 30], [30000, 30000, 30000, 30]], { storage: 62000, production: [1000, 1000, 1000] }),
  ] };
  // 98% of 62000 = 60760 ≥ 60000 for two steps; a 1000/h production margin over 6 min = 100 more: still fits.
  assert.equal(solveValid(world).targets[0].steps, 2);
  assert.equal(solveValid(world, { bufferPct: 5 }).targets[0].steps, 1, '95% = 58900 < 60000');
});

test('the queue counts as covered time: a long queue needs fewer steps', () => {
  const world = { villages: [
    village(1, 500, 500, [100000, 100000, 100000]),
    target(2, 501, 500, [0, 0, 0], [[1000, 1000, 1000, 30], [1000, 1000, 1000, 30]]),
  ] };
  world.villages[1].build.queueSeconds = 2400;
  const plan = solveValid(world);
  assert.deepEqual(plan.targets[0], { id: 2, before: 2400, after: 4200, free: 0, steps: 1, reached: true, why: null });
});

test('partial merchant loads only for what the steps need; nothing dropped', () => {
  const world = { villages: [
    village(1, 500, 500, [100000, 100000, 100000]),
    target(2, 501, 500, [0, 0, 0], [[1234, 2345, 345, 60]]),
  ] };
  const plan = solveValid(world);
  assert.deepEqual(plan.transports, [{ from: 1, to: 2, res: [1234, 2345, 345], merchants: 4, seconds: 360 }]);
});

test('in-flight resources count as there', () => {
  const world = { villages: [
    village(1, 500, 500, [100000, 100000, 100000]),
    target(2, 501, 500, [0, 0, 0], [[5000, 5000, 5000, 60]], { inflight: [5000, 4000, 5000] }),
  ] };
  const plan = solveValid(world);
  assert.deepEqual(plan.transports.map((t) => t.res), [[0, 1000, 0]]);
});

test('ties at the same covered time: the cheaper minute first', () => {
  // One merchant's worth of stock: only one of the two first steps can be paid.
  const world = { villages: [
    village(1, 500, 500, [1000, 1000, 1000], 3),
    target(2, 501, 500, [0, 0, 0], [[1000, 1000, 1000, 10]]), // 300/min
    target(3, 499, 500, [0, 0, 0], [[1000, 1000, 1000, 60]]), // 50/min
  ] };
  const plan = solveValid(world);
  assert.deepEqual(plan.targets.map((p) => [p.id, p.steps]), [[2, 0], [3, 1]]);
});

test('why a village stays below the target: steps ran out (with the chain end), warehouse, or short', () => {
  const step = [10000, 10000, 10000, 20];
  const world = { villages: [
    village(1, 500, 500, [30000, 30000, 30000]), // three steps: one each for 2, 4 and 5
    target(2, 501, 500, [0, 0, 0], [step]), // template done after 20 min
    target(3, 499, 500, [0, 0, 0], [step], { storage: 5000 }), // step bigger than the warehouse can take
    target(4, 500, 501, [0, 0, 0], [step, step, step]), // gets one step, then the source is empty
    target(5, 500, 499, [0, 0, 0], [step]),
  ] };
  world.villages[1].build.end = 'done';
  world.villages[4].build.end = 'farm';
  const plan = solveValid(world);
  assert.deepEqual(plan.targets.map((p) => [p.id, p.steps, p.why]), [[2, 1, 'done'], [3, 0, 'storage'], [4, 1, 'short'], [5, 1, 'farm']]);
});

test('an AM village without steps (queue past the target) counts as reached', () => {
  const world = { villages: [village(1, 500, 500, [0, 0, 0]), { ...village(2, 501, 500, [0, 0, 0], 0), build: { queueSeconds: 7200, steps: [] } }] };
  const plan = solveValid(world);
  assert.equal(plan.reached, 1);
  assert.equal(plan.reachedBefore, 1);
  assert.deepEqual(plan.transports, []);
});

/** Deterministic random worlds (mulberry32). */
function randomWorld(seed, villages, targets) {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const list = [];
  for (let id = 1; id <= villages; id++) {
    const v = village(id, int(400, 440), int(400, 440), [int(0, 150000), int(0, 150000), int(0, 150000)], int(0, 120), { storage: 200000 });
    if (rnd() < 0.3) v.inflight = [int(0, 20000), int(0, 20000), int(0, 20000)];
    if (id <= targets) {
      const steps = Array.from({ length: int(0, 6) }, () => ({ cost: [int(500, 40000), int(500, 40000), int(500, 40000)], seconds: int(60, 1800) }));
      v.build = { queueSeconds: rnd() < 0.5 ? 0 : int(0, 4000), steps };
      v.production = [int(500, 9000), int(500, 9000), int(500, 9000)];
    }
    if (rnd() < 0.1) v.sender = false;
    list.push(v);
  }
  return { villages: list };
}

test('random worlds: every plan is valid (sources, merchants, deliveries, travel)', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const world = randomWorld(seed, 4 + (seed % 25), 1 + (seed % 9));
    const options = { maxTravelSeconds: seed % 3 ? Infinity : 3600, reserve: seed % 4 ? [0, 0, 0] : [5000, 5000, 5000], keepMerchants: seed % 5, bufferPct: 2 };
    const plan = solveBuild(world, options);
    assert.deepEqual(verify(world, options, plan), [], `seed ${seed}`);
    for (const p of plan.targets) assert.ok(p.after >= p.before, `seed ${seed}: never less than before`);
  }
});

test('a big world solves quickly (500 villages, 150 AM villages)', () => {
  const world = randomWorld(42, 500, 150);
  const t0 = performance.now();
  const plan = solveBuild(world, { countProduction: true });
  const ms = performance.now() - t0;
  assert.ok(ms < 3000, `${Math.round(ms)} ms`);
  assert.ok(plan.reached > 0);
});

test('dense real account: the pair budget, not 20 nearest per sender (wood spread thin)', () => {
  // The 236-village account (§5 pruning), 7 of 10 villages Account Manager villages with
  // 12 seeded steps each. Its wood is spread thin, so a step draws on many villages: each
  // sender's 20 nearest targets left 21-27 villages at the hour, the pair budget 55-63
  // (every pair 58-68), measured on three seeds; this one 21 -> 53 of 158.
  let a = 7;
  const rnd = () => ((a = (Math.imul(a, 1103515245) + 12345) >>> 0) / 4294967296);
  const world = { villages: academyDense.world.villages.map(({ academy, ...v }) => (rnd() < 0.7
    ? { ...v, production: v.production ?? [9504, 9504, 9504], build: { queueSeconds: Math.round(rnd() * 1200), steps: Array.from({ length: 12 }, () => {
      const big = 15000 * (0.08 + rnd() * 0.92);
      return { cost: [big, big, big * 0.8].map(Math.round), seconds: Math.round(600 + rnd() * 3000) };
    }) } }
    : v)) };
  const o = { worldSpeed: 3.6, targetSeconds: 3600, maxTravelSeconds: 3600, countProduction: true };
  const budget = solveBuild(world, o);
  const nearest = solveBuild(world, { ...o, pairBudget: 0 });
  assert.deepEqual(verify(world, o, budget), []);
  assert.ok(budget.reached >= 2 * nearest.reached, `${budget.reached} vs ${nearest.reached} at the hour`);
});
