// Review audit of the SHIPPED planners (#13): bundles each of the three scripts from
// src/package-planner in memory with the real build options and checks the text reviewers
// will read — no host outside TribalWars, every request through the one throttled queue,
// the reviewer banner on top, not minified — and that each holds only its own mode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plannerOptions, buildPlannerOptions, balancerOptions } from '../../build.mjs';
import * as esbuild from 'esbuild';

const bundleOf = async (options) => (await esbuild.build({ ...options, write: false })).outputFiles[0].text;
const scripts = {
  'Noble Package Planner': await bundleOf(plannerOptions),
  'AM Resource Planner': await bundleOf(buildPlannerOptions),
  'Warehouse Balancer': await bundleOf(balancerOptions),
};

test('bundle audit: each script holds only its own plan (the approved planner nothing of the others)', () => {
  const marks = { packages: /nobleTarget|storableAfter/, build: /solveBuild|Account Manager/, balance: /solveBalance|balanceAtRisk/ };
  const own = { 'Noble Package Planner': 'packages', 'AM Resource Planner': 'build', 'Warehouse Balancer': 'balance' };
  for (const [name, bundle] of Object.entries(scripts)) {
      for (const [mode, re] of Object.entries(marks)) assert.equal(re.test(bundle), mode === own[name], `${name}: ${mode}`);
    }
  });

  for (const [name, bundle] of Object.entries(scripts)) {
  const count = (re) => (bundle.match(re) || []).length;

  test(`bundle audit (${name}): no URL or host outside TribalWars`, () => {
    assert.deepEqual(bundle.match(/\b(?:https?|wss?):\/\/|["'`]\/\/[\w.-]/g), null, 'absolute URL in the bundle');
    for (const api of ['XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'import(', 'eval(', 'new Function', '$.ajax', '$.get', '$.post', 'getScript']) {
      assert.ok(!bundle.includes(api), `uses ${api}`);
    }
    assert.ok(!/createElement\(["'](?:script|img|iframe|link)["']/.test(bundle), 'creates a loading element');
    // Every path it requests is the game itself: /game.php (incl. link_base_pure) or the world config.
    const paths = [...bundle.matchAll(/["'`](\/[a-z_]+\.php)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(paths)].sort(), ['/game.php', '/interface.php']);
  });

  test(`bundle audit (${name}): one fetch and one TribalWars.post, both through the 200 ms queue`, () => {
    assert.equal(count(/\bfetch\(/g), 1, 'fetch call sites');
    assert.equal(count(/TribalWars\.post\(/g), 1, 'TribalWars.post call sites');
    assert.equal(count(/\bqueue\d*\.add\(/g), 2, 'queued call sites (fetchText + postMarket)');
    const q = /createQueue\(\{([^}]*)\}\)/.exec(bundle.slice(bundle.indexOf('// src/package-planner/adapter/tw.js')));
    assert.ok(q, 'planner queue');
    assert.ok(+(/minIntervalMs:\s*(\d+)/.exec(q[1])?.[1] ?? 0) >= 200, `queue spacing >= 200 ms: ${q[1]}`);
    assert.match(q[1], /maxAttempts:\s*1\b/, `no automatic retry: ${q[1]}`);
  });

  test(`bundle audit (${name}): one key press = one action, a failed read waits for Retry`, () => {
    // A held Enter's key repeats (and any Enter before the last one was released) are cancelled.
    assert.match(bundle, /if \(e\.repeat \|\| enterDown\)\s*e\.preventDefault\(\);/, 'Enter repeats cancelled');
    assert.match(bundle, /addEventListener\("keyup"/, 'released on keyup');
    assert.ok(!/hold Enter|houd Enter/i.test(bundle), 'no instruction to hold Enter');
    assert.ok(/pp-retry/.test(bundle) && /retry: "Retry"/.test(bundle), 'a Retry button');
    // The script never clicks or sends by itself: no scripted clicks or key events.
    for (const act of ['.click()', 'dispatchEvent', 'new KeyboardEvent', 'new MouseEvent', '.trigger(']) assert.ok(!bundle.includes(act), `does ${act}`);
  });

  test(`bundle audit (${name}): reviewer banner on top, readable (not minified)`, () => {
    const banner = bundle.slice(0, bundle.indexOf('"use strict"'));
    assert.ok(bundle.indexOf('"use strict"') > 0, 'strict mode');
    for (const s of [name, 'One click = one action', 'only when you click', 'read-only', '5 requests/s', 'No external calls']) {
      assert.ok(banner.includes(s), `banner mentions "${s}"`);
    }
    // One wrapper keeps every name out of the page scope; nothing module-only is left.
    assert.ok(banner.trimEnd().endsWith('(() => {') && bundle.trimEnd().endsWith('})();'), 'wrapped in one IIFE');
    assert.ok(!/^(?:import|export)\b|import\.meta|^await\b/m.test(bundle), 'no module syntax');
    new Function(bundle); // parses as a classic script
    const lines = bundle.split('\n');
    assert.ok(lines.length > 1000 && Math.max(...lines.map((l) => l.length)) < 400, 'one statement per line');
    assert.ok(!/@type\b/.test(bundle), 'no leftover JSDoc type casts');
  });
}
