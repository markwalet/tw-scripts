// Review audit of the SHIPPED Troop Overview: bundles it in memory with the real build
// options and checks what reviewers read: TribalWars only, one POST (the game's own recall
// form, never retried), every request through the 200 ms queue, the banner, not minified.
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

test('troops bundle audit: one GET and one POST (the recall form), both through the 200 ms queue, the POST never retried', () => {
  assert.equal(count(/\bfetch\(/g), 2, 'fetch call sites (GET + recall POST)');
  assert.equal(count(/method:\s*["']POST["']/g), 1, 'one POST');
  assert.equal(count(/TribalWars\.post\(/g), 0, 'no TribalWars.post');
  assert.equal(count(/\bqueue\d*\.add\(/g), 2, 'queued call sites (fetchText + postForm)');
  assert.match(bundle, /method:\s*["']POST["'][\s\S]{0,300}\{\s*retry:\s*false\s*\}/, 'the POST is queued with retry off');
  const q = /createQueue\(\{([^}]*)\}\)/.exec(bundle.slice(bundle.indexOf('// src/troop-overview/adapter/tw.js')));
  assert.ok(q, 'troops queue');
  assert.ok(+(/minIntervalMs:\s*(\d+)/.exec(q[1])?.[1] ?? 0) >= 200, `queue spacing >= 200 ms: ${q[1]}`);
});

test('troops bundle audit: reviewer banner on top, one IIFE, readable', () => {
  const banner = bundle.slice(0, bundle.indexOf('"use strict"'));
  for (const s of ['Troop Overview', 'One click = one request', 'only when you click', '5 requests/s', 'No external calls']) assert.ok(banner.includes(s), `banner mentions "${s}"`);
  assert.ok(banner.trimEnd().endsWith('(() => {') && bundle.trimEnd().endsWith('})();'), 'wrapped in one IIFE');
  assert.ok(!/^(?:import|export)\b|import\.meta|^await\b/m.test(bundle), 'no module syntax');
  new Function(bundle);
  assert.ok(!/@type\b/.test(bundle), 'no leftover JSDoc type casts');
});
