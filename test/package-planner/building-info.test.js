import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBuildingInfo, stepCost, stepPop, buildSeconds, farmCapacity } from '../../src/package-planner/core/building-info.js';

const xml = readFileSync(new URL('../fixtures/package-planner/building-info.xml', import.meta.url), 'utf8');

test('reads all 16 buildings of the real enc1 building config', () => {
  const { info, warnings } = parseBuildingInfo(xml);
  assert.deepEqual(warnings, []);
  assert.equal(info.size, 16);
  assert.deepEqual(info.get('main'), {
    maxLevel: 30, cost: [90, 80, 70], costFactor: [1.26, 1.275, 1.26], pop: 5, popFactor: 1.17, buildTime: 250, buildTimeFactor: 1.2,
  });
});

test('an unreadable config (redirect page) gives a warning and no buildings', () => {
  const { info, warnings } = parseBuildingInfo('<html><body>redirect</body></html>');
  assert.equal(info.size, 0);
  assert.equal(warnings.length, 1);
});

// The user's enc1 HQ page (village with HQ 23), 2026-11-21: next level of each building.
const HQ_PAGE = [
  ['main', 24, [18313, 21371, 14244], '1:39:40', 27],
  ['garage', 3, [476, 393, 413], '0:01:28', 2],
  ['market', 17, [4036, 4877, 4036], '1:24:04', 36],
  ['farm', 30, [90692, 125517, 48331], '6:17:56', 0],
  ['hide', 3, [78, 94, 78], '0:00:26', 1],
];
const seconds = (t) => t.split(':').reduce((s, x) => s * 60 + +x, 0);

test('cost, population and build time match the real HQ page', () => {
  const { info } = parseBuildingInfo(xml);
  for (const [b, level, cost, time, pop] of HQ_PAGE) {
    const bi = info.get(b);
    assert.deepEqual(stepCost(bi, level), cost, `${b} ${level} cost`);
    assert.equal(stepPop(bi, level), pop, `${b} ${level} population`);
    assert.equal(buildSeconds(bi, level, 23), seconds(time), `${b} ${level} time`);
  }
});

test('academy level 3: cost and population fit, the build time does not (known gap, §10)', () => {
  const bi = parseBuildingInfo(xml).info.get('snob');
  assert.deepEqual(stepCost(bi, 3), [60000, 100000, 40000]);
  assert.equal(stepPop(bi, 3), 16);
  assert.notEqual(buildSeconds(bi, 3, 23), seconds('7:34:58'));
});

test("farm capacity: level 25 holds 10848, 29 holds 20476 (the user's villages), 30 holds 24000", () => {
  assert.equal(farmCapacity(1), 240);
  assert.equal(farmCapacity(25), 10848);
  assert.equal(farmCapacity(29), 20476);
  assert.equal(farmCapacity(30), 24000);
});
