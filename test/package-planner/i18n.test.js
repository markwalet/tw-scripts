import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTranslator as translator, resolveLang, STRINGS, fill, plural } from '../../src/package-planner/core/i18n.js';
import { PACKAGE_STRINGS } from '../../src/package-planner/core/strings-packages.js';
import { BUILD_STRINGS } from '../../src/package-planner/core/strings-build.js';
import { BALANCE_STRINGS } from '../../src/package-planner/core/strings-balance.js';

const makeTranslator = (lang) => translator(lang, PACKAGE_STRINGS);

test('planner i18n: each script has its own labels, none shadows a shared one', () => {
  const shared = translator('en');
  for (const table of [PACKAGE_STRINGS, BUILD_STRINGS, BALANCE_STRINGS]) {
    for (const k of Object.keys(table.en)) assert.equal(shared(k), k, `${k} is also shared`);
    for (const k of ['scriptName', 'calc', 'intro', 'maxTravelHint']) assert.ok(table.en[k], `${k} missing`);
  }
  assert.deepEqual([PACKAGE_STRINGS, BUILD_STRINGS, BALANCE_STRINGS].map((x) => x.en.scriptName), ['Noble Package Planner', 'Build Resource Planner', 'Warehouse Balancer']);
  assert.ok(BUILD_STRINGS.en.targetLabel && BALANCE_STRINGS.en.targetLabel && !PACKAGE_STRINGS.en.targetLabel);
  assert.equal(translator('en', PACKAGE_STRINGS)('cardBuild'), 'cardBuild', 'the package script has no build labels');
});

test('planner i18n: Dutch has every label English has, with the same {placeholders}', () => {
  const vars = (/** @type {string} */ x) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const [name, t] of [['shared', STRINGS], ['packages', PACKAGE_STRINGS], ['build', BUILD_STRINGS], ['balance', BALANCE_STRINGS]]) {
    assert.deepEqual(Object.keys(t.nl).sort(), Object.keys(t.en).sort(), `${name}: keys`);
    for (const k of Object.keys(t.en)) assert.equal(vars(t.nl[k]), vars(t.en[k]), `${name}.${k}: placeholders`);
  }
});

test('planner i18n: the market picks the language: Dutch on nl, English elsewhere; the script\'s labels first', () => {
  assert.equal(resolveLang('auto', 'nl'), 'nl');
  assert.equal(resolveLang('auto', 'en'), 'en');
  const nl = translator('nl', PACKAGE_STRINGS);
  assert.equal(nl('calc'), 'Pakketjes plannen');
  assert.equal(nl('wood'), 'Hout', 'shared Dutch');
  assert.equal(translator('en', PACKAGE_STRINGS)('calc'), 'Plan noble packages');
  assert.equal(translator('xx', PACKAGE_STRINGS)('calc'), 'Plan noble packages', 'unknown language: English');
});

test('planner i18n: fills placeholders and leaves unknown ones', () => {
  const t = makeTranslator('en');
  assert.equal(fill(t('cardPackages'), { n: 12 }), '12 packages to store after arrival');
  assert.equal(fill('{a} and {b}', { a: 1 }), '1 and {b}');
});

test('planner i18n: the summary says the total is storable, split into now and from transports', () => {
  const t = makeTranslator('en');
  assert.equal(
    fill(t('storableAfter'), { n: 71 }) + fill(t('storableSplit'), { now: 17, added: 54 }),
    '71 packages storable after everything arrives (17 already now, 54 from these transports)',
  );
  assert.equal(t('storableAfterOne'), '1 package storable after everything arrives');
});

test('planner i18n: the noble target line is singular for one noble', () => {
  const t = makeTranslator('en');
  assert.equal(plural(t, 'nobleTarget', 1, { packages: 72, missing: 57 }), '1 noble = 72 packages, 57 still missing');
  assert.equal(plural(t, 'nobleTarget', 5, { packages: 370, missing: 355 }), '5 nobles = 370 packages, 355 still missing');
  assert.equal(plural(t, 'fromVillages', 3), 'from 3 villages');
  assert.equal(plural(t, 'rowLine', 1, { time: '0:12:00' }), '1 merchant · arrival in 0:12:00');
  assert.equal(plural(t, 'rowLine', 1200, { time: '1:00:00' }), '1.200 merchants · arrival in 1:00:00');
});
