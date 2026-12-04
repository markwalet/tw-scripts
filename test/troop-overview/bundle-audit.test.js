// Review audit of the SHIPPED Troop Overview: bundles it in memory with the real build
// options and checks what reviewers read: TribalWars only, read-only, every request through
// the 200 ms queue, the reviewer banner on top, not minified.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { troopsOptions } from '../../build.mjs';
import * as esbuild from 'esbuild';

const { outputFiles } = await esbuild.build({ ...troopsOptions, write: false });
const bundle = outputFiles[0].text;
const count = (re) => (bundle.match(re) || []).length;

test('troops bundle audit: no URL or host outside TribalWars, only /game.php', () => {
  assert.deepEqual(bundle.match(/\b(?:https?|wss?):\/\/|["'`]\/\/[\w.-]/g), null, 'absolute URL in the bundle');
  for (const api of ['XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'import(', 'eval(', 'new Function', '$.ajax', '$.get', '$.post', 'getScript']) {
    assert.ok(!bundle.includes(api), `uses ${api}`);
  }
  const paths = [...bundle.matchAll(/["'`](\/[a-z_]+\.php)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(paths)].sort(), ['/game.php']);
});

test('troops bundle audit: read-only: one GET call site through the 200 ms queue, no POST', () => {
  assert.equal(count(/\bfetch\(/g), 1, 'fetch call sites');
  assert.equal(count(/TribalWars\.post\(|method:\s*["']POST/gi), 0, 'no POST');
  assert.equal(count(/\bqueue\d*\.add\(/g), 1, 'queued call sites (fetchText)');
  const q = /createQueue\(\{([^}]*)\}\)/.exec(bundle.slice(bundle.indexOf('// src/troop-overview/adapter/tw.js')));
  assert.ok(q, 'troops queue');
  assert.ok(+(/minIntervalMs:\s*(\d+)/.exec(q[1])?.[1] ?? 0) >= 200, `queue spacing >= 200 ms: ${q[1]}`);
});

test('troops bundle audit: reviewer banner on top, one IIFE, readable', () => {
  const banner = bundle.slice(0, bundle.indexOf('"use strict"'));
  for (const s of ['Troop Overview', 'Read-only', '5 requests/s', 'No external calls']) assert.ok(banner.includes(s), `banner mentions "${s}"`);
  assert.ok(banner.trimEnd().endsWith('(() => {') && bundle.trimEnd().endsWith('})();'), 'wrapped in one IIFE');
  assert.ok(!/^(?:import|export)\b|import\.meta|^await\b/m.test(bundle), 'no module syntax');
  new Function(bundle);
  assert.ok(!/@type\b/.test(bundle), 'no leftover JSDoc type casts');
});
