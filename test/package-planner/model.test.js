import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solverInput, totalProduction } from '../../src/package-planner/core/model.js';

const prodVillage = (id, extra = {}) => ({
  id, name: `Village ${id}`, x: 500, y: 500 + id, wood: 1000, stone: 2000, iron: 3000,
  storageMax: 400000, merchantsAvailable: 40, merchantsTotal: 46, ...extra,
});
const config = { gold: false, packageCost: { wood: 28000, stone: 30000, iron: 25000 }, speed: 3.6, unitSpeed: 0.278, warnings: [] };

test('solverInput: prod villages become solver villages; academy = academy level 1+', () => {
  const { world } = solverInput({ villages: [prodVillage(1), prodVillage(2), prodVillage(3)], academyLevels: new Map([[1, 1], [2, 0]]), config });
  assert.deepEqual(world.villages, [
    { id: 1, x: 500, y: 501, res: [1000, 2000, 3000], storage: 400000, merchants: 40, academy: true },
    { id: 2, x: 500, y: 502, res: [1000, 2000, 3000], storage: 400000, merchants: 40, academy: false },
    { id: 3, x: 500, y: 503, res: [1000, 2000, 3000], storage: 400000, merchants: 40, academy: false },
  ]);
});

test('solverInput: resources on the way (Trader overview) become the target village\'s inflight', () => {
  const { world } = solverInput({
    villages: [prodVillage(1), prodVillage(2)],
    academyLevels: new Map([[1, 1]]),
    incoming: new Map([[1, [28000, 30000, 1000]], [99, [5000, 0, 0]]]),
    config,
  });
  assert.deepEqual(world.villages.map((v) => v.inflight), [[28000, 30000, 1000], undefined]);
});

test('solverInput: package cost and world speed come from the world config', () => {
  const { options, warnings } = solverInput({ villages: [], academyLevels: new Map(), config });
  assert.deepEqual(options, { cost: [28000, 30000, 25000], worldSpeed: 3.6 });
  assert.deepEqual(warnings, []);
});

test('solverInput: no world speed in the config -> speed 1 with a warning', () => {
  const { options, warnings } = solverInput({ villages: [], academyLevels: new Map(), config: { ...config, speed: null } });
  assert.equal(options.worldSpeed, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /speed/);
});

test('solverInput: group filters — only sender-group villages send, only receiver-group academies receive', () => {
  const { world } = solverInput({
    villages: [prodVillage(1), prodVillage(2), prodVillage(3)],
    academyLevels: new Map([[1, 1], [2, 1], [3, 0]]),
    senders: new Set([2, 3]),
    receivers: new Set([1, 3]),
    config,
  });
  assert.deepEqual(world.villages.map((v) => [v.id, v.academy, v.sender]), [
    [1, true, false],   // receiver academy, not a sender
    [2, false, true],   // academy outside the receiver group: only sends
    [3, false, true],   // receiver group but no academy
  ]);
});

test('solverInput: no group (All) -> every village sends, every academy receives', () => {
  const { world } = solverInput({ villages: [prodVillage(1), prodVillage(2)], academyLevels: new Map([[1, 1], [2, 1]]), config });
  assert.deepEqual(world.villages.map((v) => [v.academy, v.sender]), [[true, undefined], [true, undefined]]);
});

// Real enc1 village: mines 30/30/30, base_production 33, speed 3.6. The game reported
// wood_prod = stone_prod = iron_prod = 2.6400000293394 /s, i.e. 9504 per hour.
const enc1 = { ...config, baseProduction: 33 };

test('solverInput: production per hour from mine levels × base production × world speed', () => {
  const { world, warnings } = solverInput({
    villages: [prodVillage(1)], academyLevels: new Map([[1, 1]]), mineLevels: new Map([[1, [30, 30, 30]]]), config: enc1,
  });
  for (const rate of world.villages[0].production) assert.ok(Math.abs(rate - 9504) < 1, `rate ${rate}`);
  assert.deepEqual(warnings, []);
});

test('solverInput: each mine has its own rate; one level up is ×1.163118', () => {
  const { world } = solverInput({
    villages: [prodVillage(1)], academyLevels: new Map([[1, 1]]), mineLevels: new Map([[1, [30, 29, 1]]]), config: enc1,
  });
  const [wood, clay, iron] = world.villages[0].production;
  assert.ok(Math.abs(clay - 9504 / 1.163118) < 1, `clay ${clay}`);
  assert.ok(Math.abs(iron - 33 * 3.6) < 1e-9, `iron ${iron}`);
  assert.ok(wood > clay);
});

test('solverInput: mine level 0 counts as level 1 (safe side)', () => {
  const { world } = solverInput({
    villages: [prodVillage(1)], academyLevels: new Map([[1, 1]]), mineLevels: new Map([[1, [0, 0, 0]]]), config: enc1,
  });
  assert.ok(Math.abs(world.villages[0].production[0] - 33 * 3.6) < 1e-9);
});

test('solverInput: an academy without mine levels gets no production margin, with a warning', () => {
  const { world, warnings } = solverInput({
    villages: [prodVillage(1), prodVillage(2)], academyLevels: new Map([[1, 1], [2, 0]]), mineLevels: new Map(), config: enc1,
  });
  assert.equal(world.villages[0].production, undefined);
  assert.equal(world.villages[1].production, undefined);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /1 academ.*mine levels/);
});

test('solverInput: no base production in the config -> the classic 30, with a warning', () => {
  const { world, warnings } = solverInput({
    villages: [prodVillage(1)], academyLevels: new Map([[1, 1]]), mineLevels: new Map([[1, [1, 1, 1]]]), config: { ...config, baseProduction: null },
  });
  assert.ok(Math.abs(world.villages[0].production[0] - 30 * 3.6) < 1e-9);
  assert.match(warnings.join('\n'), /base production/);
});

test('totalProduction: mine levels of all villages per hour, world speed and base production', () => {
  // Level 30 = 2400/h at speed 1, level 0 counts as 1 (30/h); a village without mine levels adds nothing.
  assert.deepEqual(totalProduction([[30, 30, 30], [1, 0, 25], null], { speed: 2, baseProduction: 30 }), [4860, 4860, 7055]);
  assert.deepEqual(totalProduction([[30, 1, 1]], { speed: null }), [2400, 30, 30], 'unknown speed and base: 1 and 30');
});

test('solverInput: the last arrival of what is on the way goes with it (seconds)', () => {
  const { world } = solverInput({
    villages: [prodVillage(1), prodVillage(2)], academyLevels: new Map([[1, 1]]), config,
    incoming: new Map([[1, [100, 0, 0]]]), arrivals: new Map([[1, 422]]),
  });
  assert.equal(world.villages.find((v) => v.id === 1).inflightSeconds, 422);
  assert.equal(world.villages.find((v) => v.id === 2).inflightSeconds, undefined);
});
