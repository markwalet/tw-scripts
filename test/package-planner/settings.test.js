import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settingsStore, storeFor, solverOptions, readForm, formFields, formRows, defaultTravelSeconds, settingsLine, BUFFER_PCT } from '../../src/package-planner/core/settings.js';
import { solve } from '../../src/package-planner/core/solver.js';
import { makeTranslator } from '../../src/package-planner/core/i18n.js';
import { PACKAGE_STRINGS } from '../../src/package-planner/core/strings-packages.js';
import { BUILD_STRINGS } from '../../src/package-planner/core/strings-build.js';
import { BALANCE_STRINGS } from '../../src/package-planner/core/strings-balance.js';

// One empty academy (100k warehouse) and one source 2 fields away (720 s at speed 1, within
// package mode's 0:15 default)
// holding exactly 3 packages, with 83 merchants per package.
const world = {
  villages: [
    { id: 1, x: 500, y: 500, res: [0, 0, 0], storage: 100000, merchants: 0, academy: true },
    { id: 2, x: 502, y: 500, res: [84000, 90000, 75000], storage: 400000, merchants: 249, academy: false },
  ],
};
const packagesWith = (change) => solve(world, solverOptions({ ...settingsStore.defaults(), ...change })).packages;
const DEFAULTS = { version: 1, maxTravelSeconds: null, reserve: [0, 0, 0], keepMerchants: 0, nobles: null, senderGroup: 0, receiverGroup: 0, groups: [], formOpen: false, mode: 'packages', targetSeconds: null };
const buildStore = storeFor('build', 3600);
const balanceStore = storeFor('balance', 8 * 3600);

test('planner settings: the edit form reads what players type', () => {
  const current = settingsStore.defaults();
  const { settings, invalid } = readForm(
    { target: '', maxTravel: '3:00', wood: '10.000', stone: '5000', iron: '', keepMerchants: '12', nobles: '', senderGroup: '0', receiverGroup: '0' },
    current,
  );
  assert.deepEqual(invalid, []);
  assert.deepEqual(settings, { ...DEFAULTS, maxTravelSeconds: 10800, reserve: [10000, 5000, 0], keepMerchants: 12 });
  assert.equal(readForm({ ...formFields(current), maxTravel: '1:30:15' }, current).settings.maxTravelSeconds, 5415);
  assert.equal(readForm({ ...formFields(current), maxTravel: '' }, current).settings.maxTravelSeconds, null, 'empty = no limit');
});

test('planner settings: a field that does not parse keeps its value and is reported', () => {
  const current = { ...settingsStore.defaults(), maxTravelSeconds: 3600, keepMerchants: 4 };
  const { settings, invalid } = readForm({ ...formFields(current), maxTravel: '3:75', keepMerchants: 'many' }, current);
  assert.deepEqual(invalid, ['maxTravel', 'keepMerchants']);
  assert.deepEqual(settings, current);
});

test('planner settings: form fields show the current settings', () => {
  const s = { ...settingsStore.defaults(), maxTravelSeconds: 10800, reserve: [10000, 0, 500], keepMerchants: 3 };
  assert.deepEqual(formFields(s), {
    target: '', maxTravel: '3:00', wood: '10000', stone: '0', iron: '500', keepMerchants: '3', nobles: '', senderGroup: '0', receiverGroup: '0',
  });
  assert.equal(formFields(settingsStore.defaults()).maxTravel, '');
});

test('planner settings: an empty travel time is the script\'s default (the form\'s placeholder)', () => {
  assert.equal(defaultTravelSeconds(settingsStore.defaults()), 900);
  assert.equal(defaultTravelSeconds({ ...buildStore.defaults(), targetSeconds: 5400 }), 5400);
  assert.equal(defaultTravelSeconds(balanceStore.defaults()), null);
});

test('planner settings: each script its own rows; buffer and production are not settings', () => {
  assert.deepEqual(formRows(settingsStore.defaults()), ['maxTravel', 'villages', 'keepHome', 'nobles']);
  assert.deepEqual(formRows(buildStore.defaults()), ['target', 'maxTravel', 'villages', 'keepHome']);
  assert.deepEqual(formRows(balanceStore.defaults()), formRows(buildStore.defaults()), 'only packages has a noble target');
  const o = solverOptions(settingsStore.defaults());
  assert.deepEqual([o.bufferPct, o.countProduction], [BUFFER_PCT, true]);
  assert.equal(BUFFER_PCT, 2);
  assert.deepEqual(settingsStore.migrate({ bufferPct: 10, countProduction: false }), DEFAULTS, 'old stored values are dropped');
});

test('planner settings: one store per script; the Noble Package Planner keeps its approved key', () => {
  const storage = memoryStorage();
  for (const mode of ['packages', 'build', 'balance']) {
    const store = storeFor(mode, mode === 'packages' ? null : 3600);
    assert.equal(store.defaults().mode, mode);
    store.save('en150', { ...store.defaults(), keepMerchants: mode.length }, storage);
  }
  assert.deepEqual([...storage.raw.keys()].sort(), ['en150pp_balance_settings', 'en150pp_build_settings', 'en150pp_settings']);
  assert.equal(storeFor('build').load('en150', storage).keepMerchants, 5);
  assert.equal(settingsStore.load('en150', storage).keepMerchants, 8);
  assert.equal(storeFor('build').migrate({ mode: 'packages' }).mode, 'build', 'the mode is the script, never stored');
});

test('planner settings: build mode (set by its plan button) and its target (default 1:00)', () => {
  const current = buildStore.defaults();
  const { settings, invalid } = readForm({ ...formFields(current), target: '1:30', nobles: '3' }, current);
  assert.deepEqual(invalid, []);
  assert.deepEqual([settings.mode, settings.targetSeconds, settings.nobles], ['build', 5400, 3]);
  assert.equal(solverOptions(settings).maxTravelSeconds, 5400, 'no max travel set: build mode caps trips at its target');
  assert.equal(solverOptions({ ...settings, maxTravelSeconds: 7200 }).maxTravelSeconds, 7200, 'a set max travel time wins');
  assert.equal(solverOptions({ ...settings, mode: 'packages' }).maxTravelSeconds, 900, 'packages: 0:15 when none is set');
  assert.equal(solverOptions({ ...settings, mode: 'packages', maxTravelSeconds: 7200 }).maxTravelSeconds, 7200, 'packages: a set max travel time wins');
  assert.equal(solverOptions({ ...settings, mode: 'balance' }).maxTravelSeconds, Infinity, 'balance: no limit');
  assert.deepEqual(readForm({ ...formFields(current), target: '' }, current).invalid, ['target'], 'a target is required');
  assert.equal(solverOptions(settings).targetSeconds, 5400);
  assert.ok(!('targetSeconds' in solverOptions(settingsStore.defaults())), 'packages: no own time');
  assert.equal(buildStore.migrate({ targetSeconds: -1 }).targetSeconds, 3600);
  assert.equal(buildStore.migrate({ targetSeconds: 7200 }).targetSeconds, 7200);
  assert.equal(settingsStore.migrate({ targetSeconds: 7200 }).targetSeconds, null, 'packages has no own time');
});

test('planner settings: balance mode (set by its plan button) and its next run (default 8:00)', () => {
  const current = balanceStore.defaults();
  const { settings, invalid } = readForm({ ...formFields(current), target: '12:00' }, current);
  assert.deepEqual(invalid, []);
  assert.deepEqual([settings.mode, settings.targetSeconds], ['balance', 43200]);
  assert.equal(solverOptions(settings).targetSeconds, 43200);
  assert.deepEqual(readForm({ ...formFields(current), target: '' }, current).invalid, ['target'], 'a next run is required');
  assert.equal(balanceStore.migrate({ targetSeconds: -1 }).targetSeconds, 28800);
});

test('planner settings: defaults plan every package the warehouse fits', () => {
  assert.equal(packagesWith({}), 3);
});

test('planner settings: max travel time shorter than the trip -> no packages', () => {
  assert.equal(packagesWith({ maxTravelSeconds: 720 }), 3);
  assert.equal(packagesWith({ maxTravelSeconds: 719 }), 0);
});

test('planner settings: a reserve stays in the sender', () => {
  assert.equal(packagesWith({ reserve: [0, 1, 0] }), 2);
});

test('planner settings: merchants kept home are not used', () => {
  assert.equal(packagesWith({ keepMerchants: 1 }), 2);
});

test('planner settings: the warehouse buffer (no longer a setting) leaves room free at the academy', () => {
  // 3 packages = 90k clay; a 10% buffer leaves 90k room, 11% only 89k.
  const o = solverOptions(settingsStore.defaults());
  assert.equal(solve(world, { ...o, bufferPct: 10 }).packages, 3);
  assert.equal(solve(world, { ...o, bufferPct: 11 }).packages, 2);
});

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), raw: data };
}

test('planner settings: defaults per DESIGN §6, saved per world', () => {
  const storage = memoryStorage();
  assert.deepEqual(settingsStore.load('en150', storage), DEFAULTS);
  settingsStore.save('en150', { ...settingsStore.defaults(), keepMerchants: 5 }, storage);
  assert.ok(storage.raw.has('en150pp_settings'));
  assert.equal(settingsStore.load('en150', storage).keepMerchants, 5);
  assert.equal(settingsStore.load('en151', storage).keepMerchants, 0);
});

test('planner settings: migration keeps valid stored values and replaces broken or missing ones', () => {
  const storage = memoryStorage({
    en150pp_settings: JSON.stringify({ version: 0, maxTravelSeconds: 7200, reserve: [5000, 'x', -1], keepMerchants: -3, bufferPct: 'lots' }),
  });
  assert.deepEqual(settingsStore.load('en150', storage), { ...DEFAULTS, maxTravelSeconds: 7200, reserve: [5000, 0, 0] });
  assert.equal(settingsStore.migrate({ maxTravelSeconds: 0 }).maxTravelSeconds, null, '0 = no limit');
  assert.deepEqual(settingsStore.migrate({ reserve: 'nope' }).reserve, [0, 0, 0]);
});

test('planner settings: sender and receiver group (0 = All) and the known group list are saved', () => {
  const d = settingsStore.defaults();
  assert.deepEqual([d.senderGroup, d.receiverGroup, d.groups], [0, 0, []]);
  const groups = [[5267, 'Noble'], [6225, 'Academy']];
  const s = settingsStore.migrate({ senderGroup: 5267, receiverGroup: 6225, groups: [...groups, [-1, 'x'], 'bad', [7, 3]] });
  assert.deepEqual([s.senderGroup, s.receiverGroup, s.groups], [5267, 6225, groups]);
  const broken = settingsStore.migrate({ senderGroup: 'x', receiverGroup: -4, groups: 'nope' });
  assert.deepEqual([broken.senderGroup, broken.receiverGroup, broken.groups], [0, 0, []]);
});

test('planner settings: the group dropdowns and the collapsed line', () => {
  const current = { ...settingsStore.defaults(), groups: [[5267, 'Noble'], [6225, 'Academy']] };
  const { settings, invalid } = readForm({ ...formFields(current), senderGroup: '5267', receiverGroup: '0' }, current);
  assert.deepEqual(invalid, []);
  assert.deepEqual([settings.senderGroup, settings.receiverGroup], [5267, 0]);
  assert.deepEqual([formFields(settings).senderGroup, formFields(settings).receiverGroup], ['5267', '0']);
});

test('planner settings: the noble target caps the plan at the packages still missing', () => {
  const s = { ...settingsStore.defaults(), nobles: 1 };
  assert.equal(solve(world, solverOptions(s, 2)).packages, 2);
  assert.equal(solve(world, solverOptions(s, 0)).packages, 0);
  assert.equal(solve(world, solverOptions(s, 9)).packages, 3);
});

test('planner settings: collect for X new nobles (empty = as many as possible)', () => {
  const current = settingsStore.defaults();
  assert.equal(current.nobles, null);
  const read = (nobles) => readForm({ ...formFields(current), nobles }, current);
  assert.equal(read('5').settings.nobles, 5);
  assert.equal(read('').settings.nobles, null);
  assert.equal(read('0').settings.nobles, null);
  assert.deepEqual(read('a few').invalid, ['nobles']);
  assert.equal(formFields(current).nobles, '');
  assert.equal(formFields({ ...current, nobles: 5 }).nobles, '5');
  assert.equal(settingsStore.migrate({ nobles: 3 }).nobles, 3);
  assert.equal(settingsStore.migrate({ nobles: 0 }).nobles, null);
  assert.equal(settingsStore.migrate({ nobles: 'x' }).nobles, null);
});

test('planner settings: folded, the form shows as one line in its own order; the fold is remembered', () => {
  const t = makeTranslator('en', PACKAGE_STRINGS);
  assert.equal(settingsLine(settingsStore.defaults(), t), 'max 0:15 · All → All · reserve 0/0/0 · 0 merchants');
  const s = { ...settingsStore.defaults(), maxTravelSeconds: 1800, reserve: [10000, 0, 500], keepMerchants: 5, nobles: 3, senderGroup: 7, groups: [[7, 'Noble']] };
  assert.equal(settingsLine(s, t), 'max 0:30 · Noble → All · reserve 10.000/0/500 · 5 merchants · 3 nobles');
  assert.equal(settingsLine({ ...buildStore.defaults(), receiverGroup: 99 }, makeTranslator('en', BUILD_STRINGS)), 'building 1:00 · max 1:00 · All → #99 · reserve 0/0/0 · 0 merchants');
  assert.equal(settingsLine(balanceStore.defaults(), makeTranslator('en', BALANCE_STRINGS)), 'next run 8:00 · no travel limit · All → All · reserve 0/0/0 · 0 merchants');
  assert.equal(settingsStore.migrate({ formOpen: true }).formOpen, true);
  assert.equal(settingsStore.migrate({ formOpen: 'no' }).formOpen, false, 'folded until the player opens it');
});
