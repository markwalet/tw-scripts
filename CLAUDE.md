# CLAUDE.md — working in tw-scripts

TribalWars scripts. Four of them live here:

- **timetool2** (public name **Send Timer**, `dist/send-timer.js`) — attack-timing aid, a ground-up rewrite of the original
  `timetool.js`. **`DESIGN.md` is its spec — read it first; it holds every locked
  decision and the rationale.** Most of this file is the operational how-to for it.
- **Noble Package Planner** (approved as of `503cce9`, revision #2139, `.net` classic worlds) —
  plans market transports so academy villages can store noble resource packages. Spec:
  **`DESIGN-package-planner.md`** (§0: approval and the split). Same layering rules as
  below (adapter / pure core / ui). Its source tree also builds two more scripts: the
  **AM Resource Planner** and the **Warehouse Balancer** (not submitted yet). The planner
  update #2260 and the AM Resource Planner #2262 were rejected 2026-12-10 (held Enter,
  automatic read retries) and fixed 2026-12-18: **one Enter press = one action** (key
  repeats cancelled until released), **no automatic retry** (`maxAttempts: 1`, a failed
  read shows Retry). Both resubmitted 2026-12-18, awaiting review. Don't bring either back. Submission texts: DESIGN-package-planner.md
  "Script Library / forum submission".
- **Troop Overview** (spike, premium) — where your troops are: home / in your other
  villages / supporting others / on the way / returning, support grouped by player, tribe or village
  (village totals, search, unit filter), support received. Recall / send back per village,
  group or all shown: one click = one POST of TW's own `command_back` form, never retried.
  Farm space (Production overview) in one line. Reads the group selected in the game
  (`game_data.group_id`), never another: TW remembers the group a page was asked for.
  Runs on any page.
- **TW Tracker Link** (`dist/tw-tracker-link.js`, submitted 2026-12-18 as of `bf2e2c2`, awaiting review;
  spec: markwalet/tw-tracker#283; submission text: `docs/tw-tracker-link-submission.md`):
  a quickbar click opens the matching tw-tracker.net page in a new tab (profile -> same
  player/tribe/village, map -> world map, else your own player page), `?utm_source=quickbar`.
  No requests at all (not even `ScriptAPI.register`: it POSTs), no storage, no settings, no
  text of its own. `test/tw-tracker-link/bundle-audit.test.js` guards that.

## What this tool is (and the hard line)

A **timing aid only**: it renders a countdown/progress bar + inputs on the attack-confirm
screen and cues *when* to click. It **never** auto-clicks, auto-submits, or sends an
attack — every send is a manual human click. The only network use is **read-only** (fetches
the target's command list to show running commands). Do not add auto-clicking, auto-send,
farm loops, or anything that submits an attack: that would make it an illegal bot and is
out of scope, permanently.

## Commands

```bash
npm install                       # once
npm run build                     # bundle every script: dist/send-timer.js (timetool2),
                                  #   dist/package-planner.js, am-resource-planner.js,
                                  #   warehouse-balancer.js, troop-overview.js,
                                  #   tw-tracker-link.js
npm run watch                     # rebuild both on change
npm test                          # unit tests for core/ + shared/ (node --test)
```

- Both outputs are readable, non-minified IIFEs with their own reviewer banner in
  `build.mjs`. To try the planner: paste `dist/package-planner.js` into the console on any
  TW page.

- Node 24, ESM (`"type": "module"`). esbuild is the only dependency.
- Gotcha: the test script uses a glob (`"test/**/*.test.js"`); `node --test test/` alone
  fails in this Node version (treats the dir as a module).

## Layout & the layering rule

```
src/
  shared/          generic modules used by BOTH scripts — never script-specific
    dom.js         h() element builder (no innerHTML soup) + injectStyle()
    queue.js       retry queue, throttled: request starts >= 200 ms apart (<= 5/s, the
                   approval limit); injectable now/setTimer for tests
    settings-store.js  createSettingsStore({name, version, defaults, migrate}) ->
                   per-world load/save/migrate/export/import (key `${world}${name}`)
    i18n.js        createI18n({tables, marketToLang}) -> translator + market->lang
    parse-prod.js  Production overview -> per village resources, storage, merchants, pop
                   (planner + Troop Overview's farm space); also exports RES
    html.js        parseHtml() -> light element tree + find/findAll/textOf/intOf. Pure (no
                   DOM), so page parsers unit-test in Node against saved pages
    overview.js    premium overview header keys, village count, paging, group menu
    load-overview.js  page=-1 then paged, merged by village id (`first` = page 1 parsed)
    urls.js        withSitter(): `&t=` on our own GETs/links when sitting
    tw-adapter.js  twAdapter(w, {label, queue}): register/storage/market/fetchText/
                   showDialog/toast. NOT pure: touches TW only through the `w` and queue
                   each script's adapter/tw.js hands in (the cast stays there)
  package-planner/ three scripts, one entry each (DESIGN-package-planner.md §0):
    bootstrap.js   Noble Package Planner -> dist/package-planner.js (the approved one)
    bootstrap-build.js / bootstrap-balance.js  -> dist/am-resource-planner.js / warehouse-balancer.js
    app.js         what they share: register, popup, preconditions, the three overviews;
                   each entry passes its own plan (solve after a paint) and view. An entry
                   imports only its own mode: bundle-audit.test.js checks each file
    adapter/tw.js  the planner's ONLY TW-globals/DOM/endpoint module (own `w` cast):
                   env, throttled fetchText, overview/config URLs, Dialog.show($(host))
    core/          PURE: parse-prod / parse-buildings / world-config parsers, overview.js
                   (header `order=` keys, paging), load-overview (page=-1 then paged),
                   parse-incoming (Trader incoming -> in-flight per target; last
                   info_village link + .wood/.stone/.iron wrapper amounts), storable, preconditions, i18n,
                   solver (§5, incl. merchant rounding), model (overviews -> solver
                   input), plan-view (plan -> summary + cards, h:mm), settings (per-world
                   schema `<world>pp_settings`, migrate, solver options, form parse, line)
                   Build mode (§10): building-info (get_building_info + cost/time/pop/
                   farm formulas), parse-am (AM list + template page), build-chain (next
                   steps per village: template walk, queue, farm rule), build-model,
                   build-solver (lowest covered time first, on solver.js's FlowNetwork)
                   Balance mode (§11): balance-model (overviews -> villages + production),
                   balance-solver (no warehouse full before the next run; one min-cost flow)
    core/strings-<mode>.js  each script's own labels (i18n.js holds the shared ones)
    ui/popup.js    layout B; Dialog shown once, renders swap the host's children; one plan
                   button; the summary and card text come from ui/view-<mode>.js
    ui/settings-panel.js  two-column form of the script's settings (settings.js formRows):
                   what to plan | what stays home; header + input each, one column on
                   mobile; a ⚙ Settings bar folds it (remembered; folded = one line);
                   TW's own tooltips explain, placeholders show defaults;
                   saves on every change. Buffer (2%) and production are not settings
  troop-overview/  the Troop Overview (entry -> dist/troop-overview.js)
    adapter/tw.js  own `w` cast + queue; troop overview URLs, info/village links
    core/parse-units.js  units_table: units from header images, complete = 5 rows per
                   village by position, away/support_detail = stacks (recall id, other
                   village, owner, tribe, distance, units)
    core/troops.js pop per unit, summary (own total = home + own villages + others + in
                   transit: TW's "total" row counts own-to-own support twice), groupStacks
                   (player/tribe/village/own) + search, villagesOf (totals per village)
    core/parse-commands.js  commands overview type=return: [data-command-type] + units per
                   row; "show all" stops at 1000 rows -> the 25-row pages after it. Only the
                   returning filter is read: on the way = in transit - returning
    core/recall.js the page's form -> fields (units_back[v][]=stack id); outcome: the
                   game's redirect = done (NOT followed: it rebuilds the ~2 MB overview),
                   else its error box / stacks still listed. Feedback via TW's own toasts
    core/share.js  what is shown as TW BBCode ([player]/[ally]/[coord]/[unit]), plain
                   lines (no table, no population: the player's choice): one group = a
                   line per village; all shown = per group its units, then its villages.
                   Copied by the popup's Share buttons (shared/dom.js copyText)
    ui/popup.js    summary table + tabs + filters; only the list re-renders on input;
                   links open in a new tab (the popup stays)
  tw-tracker-link/  TW Tracker Link (entry -> dist/tw-tracker-link.js)
    adapter/tw.js  the only module touching game_data, location and window.open
    core/target-url.js  game data + query string -> tw-tracker URL (pure)
  test/fixtures/troop-overview/  trimmed, anonymised slices of the user's enc1 troop
                   overview (away_detail, support_detail, complete) + commands (return)
  test/fixtures/package-planner/  trimmed, anonymised slices of the user's real enc1
                   pages (prod, buildings) + real public world configs (classic, coin)
                   + enc1's public building config (building-info.xml)
  test/fixtures/timetool2/  anonymised slice of an enc1 village page (commands table)
  bootstrap.js     timetool2 entry: register (AUTHOR), refuse wrong page / no travel time,
                   wire modules, link-or-remember arrival, start
  adapter/         the ONLY place that touches TW globals + TW-owned DOM
    tw.js          globals (Timing, server_utc_diff, game_data, $, ScriptAPI, Dialog, UI), TW DOM;
                   requests via shared/tw-adapter.js fetchText (own 200 ms queue, &t=)
    clock.js       now() + refocus-resync (the Chrome tab-switch fix)
  core/            PURE JS — no DOM, no globals — unit-tested in test/
    time-math.js   send-time, bar math (waiting/ready/late/idle), paste parser, SERVER wall
                   clock (epoch + server_utc_diff, UTC getters) (the correctness-critical part)
    incomings-parse.js  commandArrivals: data-endtime + the grey ms from the other cell
    settings.js    timetool2's settings schema (v2) on shared/settings-store.js; keptArrival
    i18n.js        timetool2's UI-label tables on shared/i18n.js; DATA reads are language-agnostic
  ui/
    renderer.js    re-exports the one look (renderers/native.js)
    renderers/     native.js (TW's parchment look) + _base.js (layout + inputs)
    snipe-bar.js   the bar CONTROLLER: state + rAF loop + resync + passive submit listener
    incomings.js   every commands table after the form + own "Send in" countdown + click-to-fill
    settings-panel.js  gear -> native TW Dialog popup
    cues.js        Web Audio countdown beeps (background-reliable) + visual cue hook
    notify.js      tab-title side-effect (kept out of renderers)
```

**Adapter boundary (pragmatic, DESIGN.md §3).** Rule of thumb when writing any line:
*"Did TW put this on the page, or did I?"*
- TW's globals / TW-rendered DOM (`#date_arrival`, `.commands-container`, `data-endtime`,
  `Timing`, `game_data`, …) → go through `adapter/`. That's the one file to fix when TW
  changes something, and where defensive null-checks live.
- Elements *we* created (`#tt2-*`, our panel) → touch directly.
- `core/` must stay pure (no DOM, no globals) so it keeps unit-testing without a TW page.
  `shared/` follows the same rule except `dom.js` (touches only `document`, never TW).
  Anything generic both scripts need goes in `shared/` — don't copy it between scripts.
  All untyped global access is funneled through the single `const w = (window)` cast in
  `adapter/tw.js` — keep it that way so `checkJs` covers the rest.

## Invariants — don't regress these

- **Clock:** always `Timing.getCurrentServerTime()` (via `adapter/clock.js` `now()`).
  Never build a second clock, never accumulate elapsed time by ticking a counter, never
  reintroduce the original's whole-hour `serverOffset` hack. Verified against `game.js`
  (DESIGN.md §4).
- **Repaint:** `requestAnimationFrame`, re-reading the clock every frame (sample, don't
  accumulate). On `visibilitychange`/`focus`, force an immediate repaint (`onResync`) —
  this is the fix for the Chrome background-throttle desync.
- **Events:** timetool2 binds no `global_tick` at all (rAF + its own interval). If one is
  ever needed, namespace it (`global_tick.timetool2`) and never
  `$(TribalWars).off("global_tick")` (would rip out off-pack/the planner). DESIGN.md §11.
- **Planner/off-pack contract:** read `arrivalTimestamp` (epoch ms) + `endTimeWarning`
  from `document.referrer` and fill directly (no parsing). Verified byte-compatible with
  `off-pack.js` — must keep. DESIGN.md §11.
- **Incomings parsing:** read `data-endtime` (+ ms sub-span), NEVER translated header text
  (`th:contains("Aankomst")`) or natural-language dates. Keeps it language-independent.
- **`dist/` is generated** — never hand-edit; edit `src/` and rebuild.

## Reviewer-facing text lives in the build banner

esbuild strips comments from `dist/` unpredictably (JSDoc always gone; other comments
survive only in some positions). So **do not** rely on source comments reaching the shipped
file. The reviewer-facing "what/why + it's a timing aid, never auto-clicks, read-only"
summary is the `banner` in `build.mjs` — the one block guaranteed to ship. Update it there.

## Reference files (repo root, local-only, NOT bundled, NEVER committed)

These are gitignored and must never be committed: none of them is ours to redistribute
(`game.js` is InnoGames' client, `off-pack.js` a third-party script, `timetool.js` the
original script). Drop local copies in the repo root to consult them; nothing in `src/`,
`test/` or `build.mjs` may import them.

- `timetool.js` — the original script being replaced (behavioural reference).
- `game.js` — TW's compiled client. Source of truth for how `Timing`, `ScriptAPI`,
  `Dialog`, command rendering, etc. actually work. **Huge minified file** — grep with
  fixed strings and bounded patterns; complex regexes catastrophically backtrack and hang.
- `off-pack.js` — Devil's off-pack/planner. Source of the `arrivalTimestamp` contract.

## Status (submitted to the Script Library 2026-12-10, awaiting review)

Everything is wired and was checked on a live enc1 page (DESIGN.md "Verified on a live
page"): server-time clock, click-to-fill with ms, "Send in" column, remember, beeps (off by
default), settings copy/import, wrong-page message. `test/timetool2-bundle-audit.test.js`
guards what reviewers read (no external calls, one queued GET, never clicks/submits/sends,
banner). Submission text: DESIGN.md "Script Library / forum submission". Runs where a confirmation
is open (rally point, or the map's command window). Not yet seen live: sitting, mobile.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues (`markwalet/tw-scripts`, via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root (created lazily). See `docs/agents/domain.md`.
