import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseProd } from '../../src/shared/parse-prod.js';
import { buildingsEntries } from '../../src/package-planner/core/parse-buildings.js';
import { parseBuildingInfo } from '../../src/package-planner/core/building-info.js';
import { buildInput } from '../../src/package-planner/core/build-model.js';
import { solveBuild } from '../../src/package-planner/core/build-solver.js';
import { buildPlanView } from '../../src/package-planner/core/plan-view.js';

const read = (f) => readFileSync(new URL(`../fixtures/package-planner/${f}`, import.meta.url), 'utf8');
const villages = parseProd(read('prod.html')).villages;
const buildings = new Map(buildingsEntries(read('buildings.html')).entries);
const { info } = parseBuildingInfo(read('building-info.xml'));
const config = { speed: 3.6, baseProduction: 33 };

// Village 103 (HQ 22, market 13, farm 25, population full 10848/10848) is managed with a
// template that wants HQ 23 and market 15; 104 is paused; 105 uses a template that no longer exists.
const am = [
  { id: 101, template: '', active: false },
  { id: 103, template: 'Classic', active: true },
  { id: 104, template: 'Classic', active: false },
  { id: 105, template: 'Gone', active: true },
];
const templateIds = new Map([['Classic', 40]]);
const templates = new Map([[40, { steps: [{ building: 'main', level: 23 }, { building: 'market', level: 15 }], farm: { on: true, pct: 10 } }]]);
const input = (extra = {}) => buildInput({ villages, buildings, am, templateIds, templates, info, config, targetSeconds: 3600, ...extra });

test('only active villages with a known template get build steps; the rest only give', () => {
  const { world, chains, unknownTemplates } = input();
  assert.deepEqual(world.villages.filter((v) => v.build).map((v) => v.id), [103]);
  // Population full: the farm first, and it alone takes longer than the hour.
  assert.deepEqual(chains.get(103).steps.map((s) => `${s.building} ${s.level}`), ['farm 26']);
  assert.deepEqual(unknownTemplates, ['Gone']);
  assert.equal(world.villages.find((v) => v.id === 103).production.length, 3);
});

test('outside the receiver group: no build steps', () => {
  const { world } = input({ receivers: new Set([101, 102]) });
  assert.deepEqual(world.villages.filter((v) => v.build), []);
});

test('end to end on the real overviews: a plan and its cards', () => {
  const { world, options, chains } = input({ targetSeconds: 4 * 3600 });
  const plan = solveBuild(world, { ...options, countProduction: true });
  const names = new Map([['farm', 'Boerderij'], ['main', 'Hoofdgebouw']]);
  const view = buildPlanView(plan, new Map(villages.map((v) => [v.id, v])), chains, names);
  assert.equal(view.summary.managed, 1);
  const t = plan.targets[0];
  assert.ok(t.after >= t.before);
  for (const c of view.cards) assert.equal(c.id, 103);
  assert.deepEqual(view.cards[0]?.build.steps ?? [], chains.get(103).steps.slice(t.free, t.steps).map(({ building, level }) => ({ building, level, name: names.get(building) })));
});
