import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveBalance, accountSeconds, BALANCE_DEFAULTS } from '../../src/package-planner/core/balance-solver.js';

const H = 8 * 3600;
/** A village with clay only: stock, clay per hour; warehouse 100000. */
const clay = (id, x, y, stock, perHour, extra = {}) => ({ id, x, y, res: [0, stock, 0], storage: 100000, merchants: 100, production: [0, perHour, 0], ...extra });

/**
 * Checks a balance plan against the model: senders ship whole loads of what they have at
 * home (above reserve) with the merchants they have; a village never both sends and
 * receives; no receiver fills up before the horizon, also not while the transport travels.
 */
function verify(world, options, plan) {
  const o = { ...BALANCE_DEFAULTS, ...options };
  const errors = [];
  const byId = new Map(world.villages.map((v) => [v.id, v]));
  const out = new Map();
  const into = new Map();
  for (const t of plan.transports) {
    if (t.seconds > o.maxTravelSeconds) errors.push(`trip ${t.from}->${t.to} too long`);
    if (t.res.some((x) => x % o.merchantCapacity)) errors.push(`partial load ${t.from}->${t.to}`);
    if (t.merchants !== (t.res[0] + t.res[1] + t.res[2]) / o.merchantCapacity) errors.push(`merchants ${t.from}->${t.to}`);
    const s = out.get(t.from) ?? { res: [0, 0, 0], merchants: 0 };
    t.res.forEach((x, k) => { s.res[k] += x; });
    s.merchants += t.merchants;
    out.set(t.from, s);
    const g = into.get(t.to) ?? { res: [0, 0, 0], trip: 0 };
    t.res.forEach((x, k) => { g.res[k] += x; });
    g.trip = Math.max(g.trip, t.seconds);
    into.set(t.to, g);
    if (byId.get(t.from).sender === false) errors.push(`${t.from} is no sender`);
    if (byId.get(t.to).receiver === false) errors.push(`${t.to} is no receiver`);
  }
  for (const [id, s] of out) {
    const v = byId.get(id);
    if (into.has(id)) errors.push(`${id} sends and receives`);
    if (s.merchants > v.merchants - o.keepMerchants) errors.push(`${id} uses ${s.merchants} merchants`);
    s.res.forEach((x, k) => { if (x > 0 && x > v.res[k] - o.reserve[k]) errors.push(`${id} ships too much of ${k}`); });
  }
  for (const [id, g] of into) {
    const v = byId.get(id);
    const room = Math.floor(v.storage * (1 - o.bufferPct / 100));
    g.res.forEach((x, k) => {
      if (!x) return;
      const held = Math.min(v.res[k] + (v.inflight?.[k] ?? 0), v.storage);
      const p = v.production?.[k] ?? 0;
      if (held + x + (p * Math.max(o.horizonSeconds, g.trip)) / 3600 > room + 1e-6) errors.push(`${id} fills up with ${k}`);
    });
  }
  return errors;
}

function solveValid(world, options = {}) {
  const plan = solveBalance(world, options);
  assert.deepEqual(verify(world, options, plan), []);
  return plan;
}

test('account level: when every village is full if the stock were spread perfectly', () => {
  assert.ok(Math.abs(accountSeconds([100000, 100000], [50000, 50000], [10000, 10000]) - 5 * 3600) < 1);
  assert.equal(accountSeconds([100000, 100000], [100000, 100000], [10000, 10000]), 0, 'full now');
  assert.equal(accountSeconds([100000, 100000], [50000, 50000], [0, 0]), Infinity, 'no production');
  // A village making 50000/h is empty at its level (it can't help); the other holds the rest.
  assert.ok(Math.abs(accountSeconds([100000, 100000], [0, 50000], [50000, 10000]) - 5 * 3600) < 1);
});

test('a village full before the next run sends down to its level, to the village with room', () => {
  // Account: 200000 room, 100000 held, 6000/h -> full everywhere in 16:40. Levels: 1 holds
  // 16667 then (5000/h), 2 holds 83333 (1000/h). 1 fills in 2:00: sends 73 loads.
  const world = { villages: [clay(1, 500, 500, 90000, 5000), clay(2, 503, 500, 10000, 1000)] };
  const plan = solveValid(world, { horizonSeconds: H, bufferPct: 0 });
  assert.deepEqual(plan.transports.map((t) => [t.from, t.to, t.res, t.merchants]), [[1, 2, [0, 73000, 0], 73]]);
  assert.ok(Math.abs(plan.accountSeconds[1] - 60000) < 1);
  assert.deepEqual(plan.atRisk.map((p) => [p.id, Math.round(p.before), p.why]), [[1, 7200, null]]);
  assert.ok(plan.atRisk[0].after > H);
  assert.equal(plan.fixed, 1);
  assert.deepEqual(plan.receivers.map((p) => p.id), [2]);
});

test('nothing moves for a village that only fills up after the next run', () => {
  // 1 fills in 10:00 (> 8:00): no churn, however unbalanced.
  const world = { villages: [clay(1, 500, 500, 50000, 5000), clay(2, 501, 500, 0, 1000)] };
  const plan = solveValid(world, { horizonSeconds: H, bufferPct: 0 });
  assert.equal(plan.transports.length, 0);
  assert.equal(plan.atRisk.length, 0);
});

test('the whole account full before the next run: delayed where possible, and reported', () => {
  // 180000 held of 200000 room at 6000/h: full everywhere in 3:20. 2 takes only what keeps
  // it safe until the next run (92000 - 85000): 1 fills later, but still before it.
  const world = { villages: [clay(1, 500, 500, 95000, 5000), clay(2, 501, 500, 85000, 1000)] };
  const plan = solveValid(world, { horizonSeconds: H, bufferPct: 0 });
  assert.ok(plan.accountSeconds[1] < H);
  assert.deepEqual(plan.transports.map((t) => t.res), [[0, 7000, 0]]);
  assert.deepEqual(plan.atRisk.map((p) => [p.id, Math.round(p.before), Math.round(p.after), p.why]), [[1, 3600, 8640, 'account']]);
  // Nobody with room: nothing ships.
  world.villages[1].res = [0, 99000, 0];
  assert.equal(solveValid(world, { horizonSeconds: H, bufferPct: 0 }).transports.length, 0);
});

test('merchants limit what a village ships: the rest is reported', () => {
  const world = { villages: [clay(1, 500, 500, 90000, 5000, { merchants: 10 }), clay(2, 503, 500, 10000, 1000)] };
  const plan = solveValid(world, { horizonSeconds: H, bufferPct: 0 });
  assert.deepEqual(plan.transports.map((t) => t.res), [[0, 10000, 0]]);
  assert.equal(plan.atRisk[0].why, 'merchants');
  const kept = solveValid(world, { horizonSeconds: H, bufferPct: 0, keepMerchants: 10 });
  assert.equal(kept.transports.length, 0);
  assert.equal(kept.atRisk[0].why, 'merchants');
});

test('short of merchants: first what keeps each resource from filling up before the next run', () => {
  // Clay fills in 1:00 (35 loads keep it past 8:00), iron in 3:20 (14 loads). 49 merchants:
  // both get theirs, not 49 loads of clay. 2 has no production: it can hold everything.
  const world = { villages: [
    { id: 1, x: 500, y: 500, res: [0, 95000, 90000], storage: 100000, merchants: 49, production: [0, 5000, 3000] },
    { id: 2, x: 501, y: 500, res: [0, 0, 0], storage: 400000, merchants: 0 },
  ] };
  const plan = solveValid(world, { horizonSeconds: H, bufferPct: 0 });
  assert.equal(plan.accountSeconds[1], Infinity);
  assert.deepEqual(plan.transports.map((t) => t.res), [[0, 35000, 14000]]);
  assert.deepEqual(plan.atRisk.map((p) => p.why), [null]);
  // More merchants: the rest goes too, down to its level (0: 2 holds it all).
  world.villages[0].merchants = 500;
  assert.deepEqual(solveValid(world, { horizonSeconds: H, bufferPct: 0 }).transports.map((t) => t.res), [[0, 95000, 90000]]);
});

test('reserve and resources on the way', () => {
  const world = { villages: [clay(1, 500, 500, 90000, 5000), clay(2, 503, 500, 10000, 1000)] };
  // Reserve 70000: ships only 20 loads, and says why it still fills up.
  const r = solveValid(world, { horizonSeconds: H, bufferPct: 0, reserve: [0, 70000, 0] });
  assert.deepEqual(r.transports.map((t) => t.res), [[0, 20000, 0]]);
  assert.equal(r.atRisk[0].why, 'reserve');
  // 40000 already on the way to 2: it takes that much less.
  world.villages[1].inflight = [0, 40000, 0];
  const w = solveValid(world, { horizonSeconds: H, bufferPct: 0 });
  assert.ok(w.transports[0].res[1] < 73000);
});

test('nearest receivers first; a receiver never gets more than its level', () => {
  const world = { villages: [
    clay(1, 500, 500, 99000, 4000),
    clay(2, 501, 500, 40000, 4000), // near, little room below its level
    clay(3, 510, 500, 0, 4000), // far, lots of room
  ] };
  const plan = solveValid(world, { horizonSeconds: H, bufferPct: 0 });
  // Account: 300000 room, 139000 held, 12000/h -> 13:25; level 46333 each.
  assert.deepEqual(plan.transports.map((t) => [t.from, t.to, t.res[1]]), [[1, 2, 6000], [1, 3, 46000]]);
});

test('emptier receivers first, within a reasonable distance', () => {
  // 2 (1 field) is 60% full, 3 (5 fields, a 400000 warehouse) is empty: 3 gets it all.
  const world = (x3) => ({ villages: [
    clay(1, 500, 500, 99000, 10000),
    clay(2, 501, 500, 60000, 0),
    clay(3, x3, 500, 0, 0, { storage: 400000 }),
  ] });
  const near = solveValid(world(505), { horizonSeconds: H, bufferPct: 0 });
  assert.deepEqual(near.transports.map((t) => [t.to, t.res[1]]), [[3, 99000]]);
  // 30 fields away it is too far: 2 fills up to its level first, 3 gets the rest.
  const far = solveValid(world(530), { horizonSeconds: H, bufferPct: 0 });
  assert.deepEqual(far.transports.map((t) => [t.to, t.res[1]]), [[2, 40000], [3, 59000]]);
  // Off: nearest first, as before.
  const off = solveValid(world(505), { horizonSeconds: H, bufferPct: 0, emptyFirstFields: 0 });
  assert.deepEqual(off.transports.map((t) => [t.to, t.res[1]]), [[2, 40000], [3, 59000]]);
});

test('sender and receiver groups', () => {
  const world = { villages: [
    clay(1, 500, 500, 90000, 5000, { sender: false }),
    clay(2, 501, 500, 90000, 5000),
    clay(3, 502, 500, 0, 1000, { receiver: false }),
    clay(4, 503, 500, 0, 1000),
  ] };
  const plan = solveValid(world, { horizonSeconds: H, bufferPct: 0 });
  assert.ok(plan.transports.every((t) => t.from === 2 && t.to === 4));
  assert.deepEqual(plan.atRisk.map((p) => p.id), [2], 'only villages that may send count');
});

test('random worlds: every plan is valid', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let n = 0; n < 60; n++) {
    const villages = Array.from({ length: 8 + Math.floor(rnd() * 30) }, (_, i) => {
      const storage = [50675, 100000, 215219, 400000][Math.floor(rnd() * 4)];
      return {
        id: i + 1, x: 500 + Math.floor(rnd() * 30), y: 500 + Math.floor(rnd() * 30),
        res: [0, 1, 2].map(() => Math.floor(rnd() * storage)), storage, merchants: Math.floor(rnd() * 60),
        production: [0, 1, 2].map(() => Math.floor(rnd() * 20000)),
        inflight: rnd() < 0.2 ? [0, 1, 2].map(() => Math.floor(rnd() * 20000)) : undefined,
        sender: rnd() < 0.9, receiver: rnd() < 0.9,
      };
    });
    const options = { horizonSeconds: [3600, H, 24 * 3600][n % 3], bufferPct: n % 2 ? 2 : 0, reserve: n % 4 ? [0, 0, 0] : [5000, 5000, 5000], keepMerchants: n % 5, maxTravelSeconds: n % 3 ? Infinity : 3600 };
    const plan = solveValid({ villages }, options);
    for (const p of plan.atRisk) assert.ok(p.after >= p.before - 1e-6, 'sending never makes a village fill sooner');
  }
});

test('a big world solves quickly (500 villages)', () => {
  let seed = 3;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const villages = Array.from({ length: 500 }, (_, i) => ({
    id: i + 1, x: 400 + Math.floor(rnd() * 100), y: 400 + Math.floor(rnd() * 100),
    res: [0, 1, 2].map(() => Math.floor(rnd() * 400000)), storage: 400000, merchants: 50 + Math.floor(rnd() * 60),
    production: [0, 1, 2].map(() => 2000 + Math.floor(rnd() * 10000)),
  }));
  const t0 = performance.now();
  const plan = solveValid({ villages }, { horizonSeconds: H });
  assert.ok(performance.now() - t0 < 3000, `took ${Math.round(performance.now() - t0)} ms`);
  assert.ok(plan.transports.length > 0);
});
