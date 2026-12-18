// Review audit of the SHIPPED TW Tracker Link: bundles it in memory with the real build
// options and checks what reviewers read: no requests, no storage or cookies, one host
// (tw-tracker.net, only as the opened link), one window.open, the banner, not minified.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackerLinkOptions } from '../../build.mjs';
import * as esbuild from 'esbuild';

const { outputFiles } = await esbuild.build({ ...trackerLinkOptions, write: false });
const bundle = outputFiles[0].text;
const code = bundle.slice(bundle.indexOf('"use strict"'));
const count = (/** @type {RegExp} */ re) => (code.match(re) || []).length;

test('tracker link bundle audit: no requests, storage, cookies or ScriptAPI', () => {
  for (const api of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'import(', 'eval(', 'new Function', '$.ajax', '$.get', '$.post', 'getScript', 'TribalWars.', 'ScriptAPI', 'localStorage', 'sessionStorage', 'indexedDB', 'cookie', 'new Image', 'createElement']) {
    assert.ok(!code.includes(api), `uses ${api}`);
  }
});

test('tracker link bundle audit: one host, tw-tracker.net, opened once in a new tab without opener or referrer', () => {
  assert.deepEqual([...new Set(code.match(/\b(?:https?|wss?):\/\/[^/"'`\s]*/g))], ['https://tw-tracker.net']);
  assert.equal(count(/["'`]\/\/[\w.-]/g), 0, 'protocol-relative URL');
  assert.equal(count(/\.open\(/g), 1, 'one window.open');
  assert.match(code, /\.open\([^)]*["']_blank["'],\s*["']noopener,noreferrer["']\)/);
  assert.equal(count(/location\.(?:assign|replace|href\s*=)/g), 0, 'never navigates the game tab');
});

test('tracker link bundle audit: reviewer banner on top, one IIFE, readable', () => {
  const banner = bundle.slice(0, bundle.indexOf('"use strict"'));
  for (const s of ['TW Tracker Link', 'utm_source=quickbar', 'Network: none', 'no cookies, no storage', 'no text of its own']) assert.ok(banner.includes(s), `banner mentions "${s}"`);
  assert.ok(banner.trimEnd().endsWith('(() => {') && bundle.trimEnd().endsWith('})();'), 'wrapped in one IIFE');
  assert.ok(!/^(?:import|export)\b|import\.meta|^await\b/m.test(bundle), 'no module syntax');
  new Function(bundle);
  assert.ok(!/@type\b/.test(bundle), 'no leftover JSDoc type casts');
});
