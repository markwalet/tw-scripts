// Build: bundle src/ into single, NON-minified, readable scripts (each one IIFE):
//   dist/send-timer.js         (timetool2, public name Send Timer; entry src/bootstrap.js)
//   dist/package-planner.js    (entry src/package-planner/bootstrap.js)
//   dist/am-resource-planner.js (entry src/package-planner/bootstrap-build.js)
//   dist/warehouse-balancer.js (entry src/package-planner/bootstrap-balance.js)
//   dist/troop-overview.js     (entry src/troop-overview/bootstrap.js)
//   dist/tw-tracker-link.js    (entry src/tw-tracker-link/bootstrap.js)
// Readable output is a hard requirement — TW reviewers read the hosted files.
// JSDoc type comments are stripped automatically (esbuild re-prints the AST and drops
// non-legal comments); legalComments:'none' guarantees nothing lingers.

import * as esbuild from 'esbuild';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const watch = args.includes('--watch');

// JSDoc casts (`/** @type {X} */ (expr)`) and tag-only JSDoc (`/** @param … */`) are for
// checkJs; esbuild keeps some of them, and in the shipped file they only name types that
// aren't there. Drop them before bundling (comments only; the code is untouched).
const TYPE_ONLY_JSDOC = /\/\*\*\s*@(?:type|param|returns?)\b[^*]*\*\//g;
/** @type {import('esbuild').Plugin} */
const stripTypeComments = {
  name: 'strip-type-comments',
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/].*\.js$/ }, async (args) => ({
      contents: (await readFile(args.path, 'utf8')).replace(TYPE_ONLY_JSDOC, ''),
      loader: 'js',
    }));
  },
};

/** @type {import('esbuild').BuildOptions} */
const common = {
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: false,
  legalComments: 'none',
  charset: 'utf8',
  plugins: [stripTypeComments],
};

// The banner is the ONE block guaranteed to ship (esbuild strips most other comments
// unpredictably). Keep each script's reviewer-facing "what/why" summary here, not in src.

// Bundled flat inside our own wrapper, like the planner (see below).
/** @type {import('esbuild').BuildOptions} */
export const timetool2Options = {
  ...common,
  format: 'esm',
  entryPoints: [resolve(__dirname, 'src/bootstrap.js')],
  outfile: resolve(__dirname, 'dist/send-timer.js'),
  footer: { js: '})();' },
  banner: {
    js: [
      `// Send Timer — TribalWars attack-timing aid, for the attack confirmation screen.`,
      `// Shows when to click "Send attack" so the attack lands at the arrival time you choose:`,
      `// a bar that fills each second to the target millisecond, the send countdown, and a`,
      `// "Send in" column on your commands to the target (click one to take its arrival).`,
      `// A TIMING AID ONLY: it never clicks, submits or sends anything. Every attack is your`,
      `// own click on the game's button; the script only reads the time when you click it.`,
      `// Network: one read-only GET of the target's village page (your commands to it), to this`,
      `// TribalWars world, through one queue of <= 5 requests/s. No external calls.`,
      `// Optional, off until you switch them on: beeps 3-2-1 before the send moment, and the`,
      `// countdown in the tab title. Settings are kept per world in this browser.`,
      `// A ground-up rewrite inspired by Bottenkraker's TimeTool.`,
      `// Built from source; do not edit dist/ by hand.`,
      `(() => {`,
      `"use strict";`,
    ].join('\n'),
  },
};

// The planners are bundled flat (format esm, no imports/exports left) inside our own
// `(() => { … })();` wrapper: same scoping as esbuild's iife, minus one indent level on
// every line (≈ 4 KB). The wrapper keeps every name out of the page's global scope.
// Three scripts from src/package-planner: each entry imports only its own plan, solver
// and view, so each file holds only what it does.

/** The part every planner banner ends with. */
const plannerRules = [
  `// One click = one action: each button sends ONE market request for one target (TW's`,
  `// "Request resources"; one transport per click in the fallback), only when you click`,
  `// it. One request at a time: buttons lock after a click until the game answered (at`,
  `// least 200 ms); nothing is retried, repeated, stored, minted or trained automatically.`,
  `// Enter on a button acts once per key press: holding it sends nothing more (key repeats`,
  `// are ignored until Enter is released). A failed read is never retried by itself: it`,
  `// shows a Retry button (one click = one new try; the queue makes one attempt per request).`,
];

/**
 * @param {string} entry @param {string} out @param {string[]} what  the banner's own lines
 * @returns {import('esbuild').BuildOptions}
 */
const planner = (entry, out, what) => ({
  ...common,
  format: 'esm',
  entryPoints: [resolve(__dirname, `src/package-planner/${entry}`)],
  outfile: resolve(__dirname, `dist/${out}`),
  footer: { js: '})();' },
  banner: {
    js: [
      ...what,
      ...plannerRules,
      `// Built from source; do not edit dist/ by hand. Design: DESIGN-package-planner.md.`,
      `(() => {`,
      `"use strict";`,
    ].join('\n'),
  },
});

/** @type {import('esbuild').BuildOptions} */
export const plannerOptions = planner('bootstrap.js', 'package-planner.js', [
  `// Noble Package Planner — TribalWars (classic worlds) market-transport planner.`,
  `// Plans transports between your own villages so academy villages can store as many`,
  `// complete noble packages as possible.`,
  `// Network: read-only GETs of the premium overviews, the public world config and (only`,
  `// with a noble target) one academy page, plus the market requests you click — all to`,
  `// this TribalWars world, through one queue of <= 5 requests/s. No external calls.`,
]);

/** @type {import('esbuild').BuildOptions} */
export const buildPlannerOptions = planner('bootstrap-build.js', 'am-resource-planner.js', [
  `// AM Resource Planner — TribalWars market-transport planner.`,
  `// Plans transports between your own villages so every village the Account Manager`,
  `// develops can pay for its next hour (setting) of building.`,
  `// Network: read-only GETs of the premium overviews, the public world config, the Account`,
  `// Manager's construction list, the templates in use and the public building config, plus`,
  `// the market requests you click — all to this TribalWars world, through one queue of`,
  `// <= 5 requests/s. No external calls.`,
]);

/** @type {import('esbuild').BuildOptions} */
export const balancerOptions = planner('bootstrap-balance.js', 'warehouse-balancer.js', [
  `// Warehouse Balancer — TribalWars market-transport planner.`,
  `// Moves surplus out of villages whose warehouse fills up before your next run.`,
  `// Network: read-only GETs of the premium overviews and the public world config, plus the`,
  `// market requests you click — all to this TribalWars world, through one queue of`,
  `// <= 5 requests/s. No external calls.`,
]);

// Bundled flat inside our own wrapper, like the planner.
/** @type {import('esbuild').BuildOptions} */
export const troopsOptions = {
  ...common,
  format: 'esm',
  entryPoints: [resolve(__dirname, 'src/troop-overview/bootstrap.js')],
  outfile: resolve(__dirname, 'dist/troop-overview.js'),
  footer: { js: '})();' },
  banner: {
    js: [
      `// Troop Overview — TribalWars. Shows where your troops are: at home, supporting`,
      `// (which villages, which players and tribes), on the way, returning, and the support in`,
      `// your villages; grouped, searchable and filterable by unit.`,
      `// Network: GETs of the premium overviews for the group selected in the game: troops`,
      `// (combined, support sent, support received), commands (returning) and production`,
      `// (farm space), to this TribalWars world.`,
      `// Recall / send back: One click = one request, only when you click it: the game's own`,
      `// form on the troop overview ("Withdraw"/"Send back"),`,
      `// with the stacks that button covers, as ticking them there would. Never retried,`,
      `// repeated or scheduled; buttons lock until the game answered (at least 200 ms); "all`,
      `// shown" needs a second click. All through one queue of <= 5 requests/s. No external calls.`,
      `// Built from source; do not edit dist/ by hand.`,
      `(() => {`,
      `"use strict";`,
    ].join('\n'),
  },
};

// Bundled flat inside our own wrapper, like the planner.
/** @type {import('esbuild').BuildOptions} */
export const trackerLinkOptions = {
  ...common,
  format: 'esm',
  entryPoints: [resolve(__dirname, 'src/tw-tracker-link/bootstrap.js')],
  outfile: resolve(__dirname, 'dist/tw-tracker-link.js'),
  footer: { js: '})();' },
  banner: {
    js: [
      `// TW Tracker Link: TribalWars quickbar link to the matching page on tw-tracker.net.`,
      `// One click opens one new tab: on a player, tribe or village profile, that player,`,
      `// tribe or village on tw-tracker.net; on the map, the world's map there; on any other`,
      `// screen, your own player page. Every link carries ?utm_source=quickbar.`,
      `// Reads only game_data (world, screen, your player id) and the id in this page's URL.`,
      `// Network: none. No requests (not even ScriptAPI.register), no cookies, no storage, no`,
      `// settings and no text of its own. The tab opens without referrer or opener, so`,
      `// tw-tracker.net receives the link itself and nothing else.`,
      `// Built from source; do not edit dist/ by hand.`,
      `(() => {`,
      `"use strict";`,
    ].join('\n'),
  },
};

const builds = [
  { name: 'dist/send-timer.js', options: timetool2Options },
  { name: 'dist/package-planner.js', options: plannerOptions },
  { name: 'dist/am-resource-planner.js', options: buildPlannerOptions },
  { name: 'dist/warehouse-balancer.js', options: balancerOptions },
  { name: 'dist/troop-overview.js', options: troopsOptions },
  { name: 'dist/tw-tracker-link.js', options: trackerLinkOptions },
];

// Imported (the bundle audit test) -> only export the options; run as a script -> build.
const isMain = import.meta.url === pathToFileURL(process.argv[1] || '').href;

if (!isMain) {
  // nothing to do
} else if (watch) {
  for (const { options } of builds) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
  }
  console.log('watching…');
} else {
  await Promise.all(builds.map(({ options }) => esbuild.build(options)));
  for (const { name } of builds) console.log(`built ${name}`);
}
