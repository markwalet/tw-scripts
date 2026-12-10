// Review audit of the SHIPPED timetool2 — Send Timer, dist/send-timer.js (as test/package-planner/bundle-audit.test.js does for
// the planners): bundles it in memory with the real build options, for every look, and checks
// the text reviewers will read — no host outside TribalWars, its one request through the
// 200 ms queue, the hard line (it never clicks, submits or sends), the banner, not minified.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import * as esbuild from 'esbuild';
import { timetool2Options } from '../build.mjs';

const renderers = ['native', 'modern', 'minimal'];
const bundles = Object.fromEntries(
  await Promise.all(
    renderers.map(async (r) => {
      const alias = { '@renderer': resolve(import.meta.dirname, `../src/ui/renderers/${r}.js`) };
      const out = await esbuild.build({ ...timetool2Options, alias, write: false });
      return [r, out.outputFiles[0].text];
    }),
  ),
);

for (const [look, bundle] of Object.entries(bundles)) {
  const count = (re) => (bundle.match(re) || []).length;

  test(`timetool2 audit (${look}): no URL or host outside TribalWars`, () => {
    assert.deepEqual(bundle.match(/\b(?:https?|wss?):\/\/|["'`]\/\/[\w.-]/g), null, 'absolute URL in the bundle');
    for (const api of ['XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'import(', 'eval(', 'new Function', '$.ajax', '$.get', '$.post', 'getScript']) {
      assert.ok(!bundle.includes(api), `uses ${api}`);
    }
    assert.ok(!/createElement\(["'](?:script|img|iframe|link)["']/.test(bundle), 'creates a loading element');
    const paths = [...bundle.matchAll(/["'`](\/[a-z_]+\.php)/g)].map((m) => m[1]);
    assert.ok(paths.every((p) => p === '/game.php'), `requests ${paths}`);
  });

  test(`timetool2 audit (${look}): one read-only fetch, through the 200 ms queue`, () => {
    assert.equal(count(/\bfetch\(/g), 1, 'fetch call sites');
    assert.equal(count(/\bqueue\d*\.add\(/g), 1, 'queued call sites (fetchText)');
    assert.ok(!/method:\s*["'`]POST/i.test(bundle), 'a POST');
    const q = /createQueue\(\{([^}]*)\}\)/.exec(bundle.slice(bundle.indexOf('// src/adapter/tw.js')));
    assert.ok(q, 'timetool2 queue');
    assert.ok(+(/minIntervalMs:\s*(\d+)/.exec(q[1])?.[1] ?? 0) >= 200, `queue spacing >= 200 ms: ${q[1]}`);
  });

  test(`timetool2 audit (${look}): the hard line — it never clicks, submits or sends`, () => {
    for (const act of ['.click(', '.submit(', 'requestSubmit', 'dispatchEvent', '.trigger(', 'new MouseEvent', 'new KeyboardEvent', 'TribalWars.post', 'TribalWars.get', 'ajaxaction']) {
      assert.ok(!bundle.includes(act), `does ${act}`);
    }
    // The game's "Send attack" button is only ever listened to (it logs the ms you clicked).
    const uses = [...bundle.matchAll(/confirmSubmit\(\)/g)].map((m) => bundle.slice(m.index, m.index + 60));
    assert.equal(uses.length, 1, 'one look-up of the send button');
    const after = bundle.slice(bundle.indexOf('confirmSubmit()'), bundle.indexOf('confirmSubmit()') + 200);
    assert.match(after, /submit\.addEventListener\("click"/, 'the send button: a listener only');
    // Enter in our own fields must not submit the attack form.
    assert.match(bundle, /e\.key === "Enter"\) \{\s*e\.preventDefault\(\);/, 'Enter in our fields is swallowed');
  });

  test(`timetool2 audit (${look}): reviewer banner on top, readable (not minified)`, () => {
    const banner = bundle.slice(0, bundle.indexOf('"use strict"'));
    assert.ok(bundle.indexOf('"use strict"') > 0, 'strict mode');
    for (const s of ['Send Timer', 'TIMING AID ONLY', 'never clicks, submits or sends', 'read-only', '5 requests/s', 'No external calls', 'off until you switch them on', 'Bottenkraker']) {
      assert.ok(banner.includes(s), `banner mentions "${s}"`);
    }
    assert.ok(!banner.includes('renderer'), 'no build detail in the banner');
    assert.ok(banner.trimEnd().endsWith('(() => {') && bundle.trimEnd().endsWith('})();'), 'wrapped in one IIFE');
    assert.ok(!/^(?:import|export)\b|import\.meta|^await\b/m.test(bundle), 'no module syntax');
    new Function(bundle); // parses as a classic script
    const lines = bundle.split('\n');
    assert.ok(lines.length > 800 && Math.max(...lines.map((l) => l.length)) < 400, 'one statement per line');
    assert.ok(!/@type\b/.test(bundle), 'no leftover JSDoc type casts');
  });
}
