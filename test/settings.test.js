import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, migrate, exportJSON, importJSON, keptArrival } from '../src/core/settings.js';

test('exportJSON produces pretty-printed JSON that parses back to the same object', () => {
  const settings = defaults();
  const json = exportJSON(settings);
  assert.equal(typeof json, 'string');
  assert.ok(json.includes('\n'), 'expected pretty-printed (multi-line) output');
  assert.deepEqual(JSON.parse(json), settings);
});

test('exportJSON -> importJSON round-trips a full settings object', () => {
  const settings = {
    ...defaults(),
    tabTitle: false,
    language: 'nl',
    colors: { ...defaults().colors, waiting: '#123456' },
    cues: { ...defaults().cues, enabled: false, volume: 0.75 },
  };
  const got = importJSON(exportJSON(settings));
  assert.deepEqual(got, settings);
});

test('importJSON throws (does not swallow) on malformed JSON', () => {
  assert.throws(() => importJSON('not json'), SyntaxError);
  assert.throws(() => importJSON('{oops:'), SyntaxError);
});

test('importJSON runs migrate: an object missing groups comes back with defaults filled', () => {
  const got = importJSON(JSON.stringify({ version: 1, tabTitle: false }));
  assert.deepEqual(got.colors, defaults().colors);
  assert.deepEqual(got.cues, defaults().cues);
  assert.equal(got.tabTitle, false);
  assert.equal(got.version, defaults().version);
});

test('importJSON on JSON null falls back to defaults, same as migrate(null)', () => {
  assert.deepEqual(importJSON('null'), migrate(null));
  assert.deepEqual(importJSON('null'), defaults());
});

test('migrate: before v2 the stored beeps/tab title were defaults → off; v2 choices are kept', () => {
  const v1 = migrate({ version: 1, cues: { enabled: true, volume: 0.3 }, tabTitle: true });
  assert.deepEqual(v1.cues, { enabled: false, volume: 0.3 });
  assert.equal(v1.tabTitle, false);
  const v2 = migrate({ version: 2, cues: { enabled: true, volume: 0.3 }, tabTitle: true });
  assert.deepEqual(v2.cues, { enabled: true, volume: 0.3 });
  assert.equal(v2.tabTitle, true);
  assert.equal(defaults().cues.enabled, false);
  assert.equal(defaults().tabTitle, false);
  assert.equal(migrate({ version: 1, colors: { idle: 'green' } }).colors.idle, defaults().colors.idle);
});

test('keptArrival: remember on and the kept arrival still to come → that arrival', () => {
  assert.equal(keptArrival({ remember: true, rememberedArrival: 2_000 }, 1_000), 2_000);
});

test('keptArrival: passed, never kept, or remember off → null', () => {
  assert.equal(keptArrival({ remember: true, rememberedArrival: 1_000 }, 1_000), null); // passed
  assert.equal(keptArrival({ remember: true, rememberedArrival: null }, 1_000), null);
  assert.equal(keptArrival({ remember: false, rememberedArrival: 2_000 }, 1_000), null);
});

test('migrate keeps a stored arrival, drops a broken one', () => {
  assert.equal(migrate({ version: 2, remember: true, rememberedArrival: 1796911814511 }).rememberedArrival, 1796911814511);
  assert.equal(migrate({ version: 2, rememberedArrival: 'x' }).rememberedArrival, null);
  assert.equal(defaults().rememberedArrival, null);
});
