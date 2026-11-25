import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBuildingInfo, stepCost, stepPop, buildSeconds, farmCapacity, storageCapacity } from '../../src/package-planner/core/building-info.js';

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

test('academy level 3: its own correction, exact at three HQ levels', () => {
  const bi = parseBuildingInfo(xml).info.get('snob');
  assert.deepEqual(stepCost(bi, 3), [60000, 100000, 40000]);
  assert.equal(stepPop(bi, 3), 16);
  assert.equal(buildSeconds(bi, 3, 22), seconds('7:57:43'));
  assert.equal(buildSeconds(bi, 3, 23), seconds('7:34:58'));
  assert.equal(buildSeconds(bi, 3, 24), seconds('7:13:18'));
});

// The user's build-time check, 25 enc1 HQ pages (2026-11-22). The HQ level is the one the
// step starts with: queued HQ upgrades count (those villages showed HQ 21 / 23 with 3 / 1
// HQ levels queued). Every point below was a mismatch before (levels 1-2, academy, HQ).
const HQ_PAGES = [
  ['barracks', 21, 24, '1:51:16'], ['farm', 27, 24, '3:34:05'], ['garage', 11, 24, '0:53:02'],
  ['main', 25, 24, '1:53:11'], ['market', 12, 24, '0:29:41'], ['wall', 7, 24, '0:11:09'],
  ['garage', 4, 24, '0:04:19'], ['market', 18, 24, '1:36:31'],
  ['hide', 2, 21, '0:00:02'], ['hide', 2, 22, '0:00:02'],
];

test('build times match the HQ pages, with queued HQ upgrades counted and levels 1-2 in seconds', () => {
  const { info } = parseBuildingInfo(xml);
  for (const [b, level, hq, time] of HQ_PAGES) {
    // Within a second: the correction table has 6 digits (garage 11: 3183 s vs the game's 3182).
    const d = buildSeconds(info.get(b), level, hq) - seconds(time);
    assert.ok(Math.abs(d) <= 1, `${b} ${level} at HQ ${hq}: ${d} s off`);
  }
  assert.ok(buildSeconds(info.get('main'), 1, 1) < 10, 'level 1: seconds as well (assumed)');
});

test("farm capacity: level 25 holds 10848, 29 holds 20476 (the user's villages), 30 holds 24000", () => {
  assert.equal(farmCapacity(1), 240);
  assert.equal(farmCapacity(25), 10848);
  assert.equal(farmCapacity(29), 20476);
  assert.equal(farmCapacity(30), 24000);
});

test('warehouse capacity: enc1 Production overview values', () => {
  const seen = { 1: 1000, 22: 76604, 24: 115798, 25: 142373, 26: 175047, 27: 215219, 30: 400000 };
  for (const [level, cap] of Object.entries(seen)) assert.equal(storageCapacity(+level), cap, `level ${level}`);
});
