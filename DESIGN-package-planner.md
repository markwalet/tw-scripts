# Noble Package Planner — Design

A TribalWars (international, `.net`) script for **classic worlds** (resource packages, no
coin minting). It plans market transports between the player's own villages so academy
villages end up holding as many **complete noble packages** as possible, then lets the
player send them with as few clicks as the rules allow. The player stores the packages
themselves (Academy › Store); this script never stores, trains or submits anything else.

This document holds the locked decisions (grilling session, 2026-10-30) and their
rationale. It is the spec the implementation is built against. Lives in the same repo as
timetool2 and shares its adapter/core/ui conventions (see `CLAUDE.md`, `DESIGN.md`).

> **Legality**: one click = one action. Every transport/request is a manual click or one
> Enter key press (a held Enter sends nothing more: Script Library review, 2026-12-18).
> No auto-send, no automatic retry, no reacting to events, no external network calls, no
> Premium Exchange. Built for Support approval and the in-game **Script Library**.

---

## 0. Approval and the three scripts (2026-12-10)

- **Approved**: the Noble Package Planner as built from commit `503cce9` (2026-11-03,
  package mode only). Since then: build mode (§10), balance mode (§11), production until
  the last own arrival, the solver's pair budget (§5: the approved build's fixed 20
  nearest academies cut a dense 236-village account from 85 packages to 26 at 0:30) and
  the 0:15 default travel limit.
- **Three scripts from one source tree**, each its own entry, bundle and approval:
  | Script | Entry | Built file | Settings key |
  |---|---|---|---|
  | Noble Package Planner | `bootstrap.js` | `dist/package-planner.js` | `<world>pp_settings` (as approved) |
  | AM Resource Planner (§10) | `bootstrap-build.js` | `dist/am-resource-planner.js` | `<world>pp_build_settings` |
  | Warehouse Balancer (§11) | `bootstrap-balance.js` | `dist/warehouse-balancer.js` | `<world>pp_balance_settings` |
  Why: the approved planner's update stays small and is reviewed on its own; build and
  balance mode were never reviewed and get their own review; each popup has one button and
  settings that fit. `app.js` holds what they share (register, popup, preconditions, the
  three overviews); each entry adds its own plan, solver, view (`ui/view-<mode>.js`) and
  labels (`core/strings-<mode>.js`), so each file holds only its own mode
  (`bundle-audit.test.js` checks it). Only the Noble Package Planner refuses coin worlds.
- **Work budget** (§5, `fillWork`, 2026-12-10): the greedy picks cheapest-first only
  within 4 M search steps per network (~1 s), then keeps every package that fits. On the
  247-village account at 0:30 it spent 95% of 6.6 s on packages it routed and undid as not
  the cheapest; with the budget 2.8 s, same 119 packages. A smaller budget loses packages
  (236 villages at 0:30: 1 M 80 of 85), 4 M kept the count on all six real cases measured.
  The rest of the time is packages that turn out impossible:
- **Trial first** (§5, 2026-12-10): near the end of a plan most attempts are impossible
  (247 villages, 61 packages left at 0:30: 452 attempts, 71% of 4.7 s), nearly all on wood
  (spread thin, its villages' merchants busy). After the first impossible one, the next
  package first routes only the resource the last one failed on and undoes it; impossible
  alone = impossible with the rest, so the full routing is skipped. Possible: routed exactly
  as before (without the work budget the plans are identical; with it, the same package
  count on all four captures). 4.8 s -> 2.4 s. Tried and dropped: routing the scarcest
  resource first, stopping a costly attempt early, a supply-walking cost estimate, and a
  free-supply cut check (never fires: the wood is there, its merchants are not).
- **Scrolling** (2026-12-10): the card list lost its own scroll area (two vertical
  scrollbars once the popup grew taller than the window) and the content is at most 560 px
  but never wider than the popup's room (`max-width:100%`; TW's popup scrollbar takes 4 px,
  which made the fixed 560 px scroll sideways). The scrollbar is now TW's own styled one.
- **Settings simplified** (§6): the warehouse buffer (2%) and counting production until
  arrival (on) are no longer settings; old stored values are dropped. The settings are a
  form, always open, in two columns: what to plan (Max travel time, Villages: sender →
  receiver group, Nobles to plan for) and what stays home (Reserve resources: wood/clay/iron,
  then Reserve merchants). Each setting a header with its input under it, the explanation in its
  tooltip (TW's own, `UI.ToolTip`), a default as the input's placeholder (0:15, "no
  limit"); one column on mobile. A *⚙ Settings* bar unfolds it (folded at first, remembered per script);
  folded, the bar shows the settings in one line (`max 0:15 · All → All · reserve 0/0/0 ·
  0 merchants`).
- **Published** (2026-12-10): the Noble Package Planner update above went live.
- **AM Resource Planner submitted** (2026-12-10, `aeebe46`, awaiting review; §10
  "Submission"; renamed from Build Resource Planner, Dutch AM-grondstoffenplanner): the
  package planner's pair budget instead of a fixed 20 nearest per sender, a stack overflow
  on very large accounts fixed, the cards name buildings as the game does (any language),
  the actionable warnings and a "no Account Manager village" summary in English and Dutch.

## 1. User flow

1. Run from the quickbar — **any page**. A native TW popup (`Dialog.show`) opens.
2. **Settings** are at the top of the popup (§6), with a **Calculate** button.
3. Calculate → reads all data (§4), runs the solver (§5), renders **below the settings in
   the same popup**:
   - a **summary line**: `+N packages · M merchants · longest trip h:mm`, plus
     `After arrival: N packages ready to store → Academy › Store` (link to the academy's
     Store sub-tab), and, if a noble target is set, `X nobles = P packages, Q still missing`;
   - the **send list**: one row per target (§7).
4. Change a setting → press Calculate again. The plan is a **snapshot**: computed once per
   Calculate, never re-planned under the user's mouse.
5. Click each row's Send button, or press **Enter** once per card (desktop).
6. The player goes to Academy › Store when resources have arrived and mass-stores.

**Popup layout** (picked from the prototype, variant B; the prototype was removed in #13):
- ~560 px wide on desktop, full width on mobile.
- The intro under the title, then the settings: a two-column form, always open, only the
  script's own settings (§6, §0; one column on mobile; the old collapsed line with *edit*
  is gone). One full-width plan button (one per mode in one
  popup from §10 until the split, §0).
- **Total resources** (2026-11-22): `Total in your villages:` wood/clay/iron, on the opening
  screen (one read of the Production overview when the popup opens, group 0; shown only
  while no plan was asked for, a failed read shows nothing) and in every plan's summary.
  Below it (2026-11-24) `Production (estimate):` wood/clay/iron per hour, summed from the
  mine levels (§5's production formula, world speed, base production; paladin and flag
  bonuses not included). Opening screen: one more read, the Buildings overview, after the
  Production overview, skipped once a plan button was clicked; plans: 0 extra requests.
- One **summary line**, no stat tiles: `N packages storable after everything arrives (S already now, N−S from these transports) → Academy › Store`
  (the solver total includes what the academies can store already without transports),
  `Last arrival in h:mm · k of n sent`, and the noble-target line when set.
- One **card per target**: name + coords; `N packages to store after arrival`;
  wood/clay/iron totals · `from K villages` · `last arrival in h:mm` (only the latest
  arrival, never per-source times). No abbreviations anywhere.
- The send button sits **top-right of every card**. A sent card **moves to the bottom**
  (greyed, `✓ Sent`) at once, so the list keeps its height (TW centres the dialog
  vertically; removing cards made it jump) and the next card's button lands under the
  cursor: repeated clicking on one spot or pressing Enter goes fast. Only the ~200 ms
  lock remains.
- The dialog is shown **once**; re-renders replace its contents (re-calling
  `Dialog.show` closes and fades it in again, which is slow).

**Failure / captcha** (#19): a card the game refuses (its own error message, e.g. "Not
enough resources available") is marked `✗ Failed` with that message and offers **its own**
*Send village by village* rows (§7); every other card stays usable and focus moves on as
after a success: the next Enter press sends the next card. The game's message is shown
as plain text (several errors come as an HTML list: items joined). (Until 2026-12-18 two
game errors in a row stopped everything: a held Enter could run through every card while
the game refused them all. With one press per card the player sees each refusal, so that
stop and its message are gone.) Bot protection (captcha), an HTTP error, no answer, or sending
unavailable stop everything: the remaining rows grey out. A stop holds until the popup
closes, whichever plan's request caused it (also after Recalculate). No retry or captcha
logic. The player refreshes, solves the captcha and runs
the script again; in-flight transports count as already arrived (§4), so the new plan picks
up where the old one stopped.
Why (live run, enc1 v2): card 31 of 44 failed with "Not enough resources available" although
the game's latest reported numbers covered it: something outside the plan (the user's other
scripts) spent resources at a source between the last report and the click. That will keep
happening; one short card must not block the rest.

**Live observation (enc1, first full run):** card 15 of 51 failed with the game's "Not
enough resources available" after 14 successful Request-resources clicks; the evidence was
lost on the refresh. A solver fuzz run (400 generated worlds) never ships more than a source
holds, so the overview snapshot and the source's real stock at click time diverged (cause
unknown). Hence (#16):
- ~~Evidence kept in "Copy debug info"~~ — removed for the public release, together with
  the "Copy debug info" button itself (failures show the game's message on the card).
- **The game's own numbers are checked before each send** (§7).

## 2. Preconditions (refuse with a clear message otherwise)

- **Premium account** (`window.premium`) — the data comes from premium overviews. Always
  required; no non-premium mode.
- **Classic world**: world config `snob.gold === 0`. Coin worlds (`gold = 1`) are refused.
- Works while **sitting** another account: TW's request helper adds `&t=<id>`
  automatically; our own GETs (and the Academy › Store link) get it from `core/urls.js`
  `withSitter`, applied in the adapter's `fetchText`, when `game_data.player.sitter > 0`.

## 3. Architecture

Same layering as timetool2 (`DESIGN.md` §2–3), with a second esbuild entry producing
`dist/package-planner.js` (readable, non-minified IIFE, reviewer banner in `build.mjs`).

```
src/
  shared/                  lifted from timetool2 where generic (dom.js h(), queue.js,
                           settings load/save/migrate, i18n helper)
  package-planner/
    bootstrap.js           register (author constant), preconditions, open popup
    adapter/tw.js          ONLY place touching TW globals, TW DOM/HTML, endpoints
    core/                  PURE, unit-tested:
      model.js             overviews + world config -> solver input
      solver.js            the optimiser (§5), including the whole-merchant rounding
                           (it is part of the discretised model, so it stays inside)
      plan-view.js         plan -> summary line + one card per target, h:mm
      settings.js          per-world settings (§6): schema, migrate, solver options
      noble-target.js      "X nobles -> packages" math
      parse-*.js           HTML -> data parsers (fixtures in test/)
    ui/popup.js            summary + cards (native look)
    ui/settings-panel.js   collapsed settings line + edit table
```

- `Dialog.show(id, content)` only accepts a **string, a jQuery object or a 1-arg
  function** (`Dialog.isContentValid` in `game.js`); a raw DOM node throws
  `invalid dialog content`. Wrap our `h()` trees in `$(…)`.
- **Native look only** (TW tables/buttons). Must work on **mobile** (`game_data.device`):
  rows become stacked cards; no Enter there, just tap.
- **English only** for v1; every label goes through the i18n table so a language is
  only a table entry. Data parsing is language-independent (ids, attributes, numbers —
  never translated header text).
- **Size**: no hard limit — keep it as small as reasonably possible without hurting
  readability (reviewers read the shipped file). Reference points from other resource
  scripts: Shinko's resource sender ≈ 26 KB (single target, no optimiser), Shinko's
  Warehouse Balancer ≈ 92 KB, Costache's resources balancer ≈ 126 KB; timetool2 ≈ 43 KB.
  Never minified or obfuscated; no large LP/MILP library in the bundle.
  **Now (#13): ≈ 79 KB** (78,635 bytes; 84,055 before the trim pass, ~77 KB before
  #8/#10/#11). The trim: one shared resource-key list, one precondition path, shared
  label/plural and resource-span helpers, JSDoc type-only comments dropped at build time
  (they named types that aren't in the shipped file), and the planner bundled flat inside
  our own `(() => { … })()` wrapper (one indent level less, ≈ 4 KB). About a third is
  the solver (§5) and the HTML reader that keeps `core/` testable without a DOM.
- Requests go through the shared queue, throttled to **≤ 5 requests/s** (200 ms spacing,
  the approval-thread limit; RedAlert's SDK uses the same).

## 4. Data sources (all read-only)

| What | Source |
|---|---|
| Resources, warehouse capacity, merchants available/total, coords | `overview_villages&mode=prod&page=-1` (+ `group=`) |
| Academy present (snob level ≥ 1), mine levels (production) | `overview_villages&mode=buildings&page=-1` |
| Transports already on the way | `overview_villages&mode=trader&type=inc&page=-1` |
| Package cost, `gold` flag, world/unit speed, base production | `/interface.php?func=get_config` (`snob.coin_wood/coin_stone/coin_iron`, `snob.gold`, `speed`, `unit_speed`, `game.base_production`) — public, cached per world |
| Packages stored, price of next noble | one academy page (`screen=snob`, of a village with an academy; "<n> x <img res>" cells: 1st = price, 2nd = stored) — fetched **only when the noble target is set** (one extra request, after the Buildings overview); without it the "stored in total" part stays hidden |
| Merchant capacity | 1000 default; read live if a page exposes it, warn when falling back |

- **Package cost and flags are read live**, never hard-coded; fall back to 28000/30000/25000
  only when parsing fails, with a visible warning.
- **In-flight transports count as present** at the target (capped by its warehouse
  limit), so running again (or after a balancer) never sends the same resources twice.
- **Noble price** (verified on two live screenshots): price of the next noble =
  1 + existing nobles + nobles in education + conquered villages; each further noble costs
  one more package. Packages needed for X new nobles = `p + (p+1) + … + (p+X−1) − stored`.

## 5. Solver

### Objective (lexicographic)
1. **Maximise total complete packages** across all academy villages (packages are
   account-wide, so which academy stores them doesn't matter).
2. Then **earliest last arrival**: the plan's longest transport (#17, user decision
   2026-10-30: every package is usable once the last delivery is in).
3. Then **minimise resource-hours on the road**: Σ amount × travel time.
4. Hard limit: **max travel time** (setting).

Planned globally across all villages at once. No clusters, no averaging. This is the
fix for what existing balancers get wrong (see §9).

### Model
- Villages *v*: resources `r[v][k]` (k ∈ wood/stone/iron), merchants `m[v]` (available −
  keep-home setting), coords. Sources = sender group; academies *A* = receiver group ∩
  villages with an academy.
- **Sources may be emptied** down to the per-resource reserve. **Academy villages can
  also send**, including emptying themselves into other academies, when that yields
  more packages.
- Academy *a* holds `n[a]` packages (integer ≥ 0). **Multiple packages per academy
  allowed**, bounded by the warehouse: for each k,
  `present + in-flight + inbound ≤ W[a]`, where
  `W[a] = storage_max − production[a][k] × (longest arrival into a) − buffer%`.
  Production at **sources** during the run is ignored (safe side). Storing a package and
  then refilling within one run is **not** modelled (time-dependent; v2 at most).
  `buffer%` is the setting (§6); the solver option `bufferPct` defaults to 2.
- **Production rate** (#8), per academy and resource, per hour:
  `game.base_production × 1.163118^(level − 1) × speed`, with the timber camp / clay pit /
  iron mine level from the Buildings overview (`td.b_wood/b_stone/b_iron`). **Zero extra
  requests**: that overview and the world config are read anyway. Checked on a real enc1
  village: mines 30, `base_production` 33 (not the classic 30, so it's read, falling back
  to 30 with a warning), speed 3.6 → 9504/h, the game's `wood_prod` (2.64/s). Level 0
  counts as level 1 (safe side). An academy without mine levels gets no margin, with a
  warning. Not modelled: bonus villages, the premium production bonus, items and events
  (all off on enc1); the buffer % covers small gaps. The exact per-village rate exists
  (`api&ajax=resources_schedule&id=<village>`, as `ResourcesForecaster` uses), but costs a
  request per academy (~120 → 24 s at 5/s), so it isn't used.
- **The margin is circular**: it limits the plan, and the plan sets the longest arrival.
  Handled in two steps, inside one solve: (1) the greedy and local search plan with the
  margin of the longest *candidate* trip into each academy (safe: no planned trip is
  longer); (2) every academy then held at that cap gets the margin of its *own* longest
  planned arrival, its longer arcs close (so no later delivery arrives after that), and
  the greedy continues in the same network. Valid by construction, no second solve. On
  synthetic 500/120 worlds with production this adds 7–15 packages, of the 9–24 between the
  candidate-margin plan and the upper bound (re-solving with the actual arrivals got 2–3
  more, but always needed 2 extra solves: up to 3× the time on scarce worlds), at no
  measurable time cost. On the user's real account (63 academies, ≤ 9504/h, longest
  trip ~32 min, warehouses far from full) the plan is unchanged: 71 packages either way.
- **Own production until arrival** (#18, user decision 2026-10-30; setting, default on).
  An academy's packages may use what it makes until its **last planned arrival** *T[a]*:
  `present + in-flight + production[a][k] × T[a] + inbound ≥ n[a] × cost[k]`. Same rates as
  the margin above (zero extra requests); the warehouse limit still applies to the total
  (the margin's formula already counts that production). Production at **sources** stays
  ignored. Off: as before. The setting exists because other scripts may spend a target's
  resources during the trip, so its production may not stay. Packages completed partly by
  production count as "from these transports" in the summary.
- **Production credit is circular too**: it depends on *T[a]*, which the plan sets, and
  here the safe side is the *shortest* arrival, not the longest (credit for a trip the plan
  doesn't make is a package that isn't there on time). So it is counted last in each solve,
  on top of the plan without it: (1) the greedy, local search and margin narrowing run as
  before; (2) for each academy with a planned delivery, its own production until its
  farthest planned delivery is credited, and **one merchant load of that delivery is
  pinned**: taken out of the network (the source's merchants and stock, the academy's
  demand), so no later re-routing can drop it and *T[a]* only grows. The pinned resource is
  the one that still needs the most, and keeps at least one full load (so when production
  alone would cover the shortfall, one load of the last delivery remains: there has to be an
  arrival to count production until); (3) the greedy continues for every academy. One
  academy at a time, since each pin re-routes flow (reading all farthest deliveries first
  pinned loads that no longer existed: an invalid plan). After the margin narrowing, so no
  re-routing moves a delivery past a narrowed margin's horizon; last, because pinning
  earlier tied loads to far sources that the greedy then lacked (−1 to −3 packages on a
  synthetic 500/120 world). The travel-cap search (#17) bounds *T[a]* from above, so the
  credit never stretches the plan: waiting longer is not a way to more packages. Measured:
  never fewer packages than without (single solves on 500/120 production worlds, 400 tiny
  and 12 mid-size random worlds, all checked by `verify-plan`). Real saved pages (63
  academies, ≤ 9504/h): **off 72 packages / last arrival 0:19 / 1108 merchants → on 74 /
  0:19 / 1052**; fixture `academy-heavy-production.js` 72 → 74 packages, 1108 → 1074
  merchants. Synthetic 500/120 production (max 3h, 500–3000/h): same packages and last
  arrival, ~1% fewer merchants (38,463 → 38,079), +13–15% time (260–575 → 296–664 ms).
  Bundle 87.8 → 91.3 KB (+3.4 KB, not minified).
- Source merchant limit: Σ shipped out of *s* ≤ `capacity × m[s]`.
- Optional cap from the noble target: Σ n[a] ≤ packages still missing.

### Whole merchant loads
Transports are rounded to whole merchant loads (1000s of combined resources). A partial
last merchant is only allowed when it completes a package. Rounding must never silently
drop resources from the books (the bug in the current balancer, `calculateLaunches`).

### Algorithm — decided by the spike (#3): (a) greedy on a min-cost flow
The model above is the **correctness spec**. The spike (2026-10-30) compared (a) greedy
*cheapest next package* + local improvement with (b) LP relaxation + rounding, test-first,
on synthetic fixtures. **(a) wins**; (b) is not kept in the codebase.

**Discretised model** (what the solver and the brute force both optimise). One *unit* = one
merchant carrying `merchantCapacity` of one resource. A source ships whole units of what
it holds above its reserve (a sub-1000 remainder per resource stays home; it is never
planned, so never dropped from the books). An academy's deficit is rounded up to whole
units, and the overshoot (< 1 unit per resource) is trimmed off its deliveries (see
*Combined loads* below): the only partial merchant is the one that completes a package.
Merchants reported per transport are `ceil(total / capacity)`, never more than the
model counted; the merchants that saves are credited back for more packages. The reserve
limits what leaves a village; an academy's own stock counts toward its own packages, and
it exports only what its packages don't need. The warehouse rule first uses the longest
*candidate* trip into the academy, then the plan's own longest arrival (see Model).

**Algorithm** (`src/package-planner/core/solver.js`, `solve(world, options) → plan`).
For a fixed package count per academy, routing is a min-cost flow
`S →(merchants) V_v →(exportable) P_vk →(distance) D_ak (deficit)`. The greedy adds one
package at a time to the academy whose next package is cheapest. It solves by successive
shortest paths, with Dijkstra on reduced costs searching *backward* from the new demand,
so each search stays local. Each addition re-routes earlier flow through the residual
graph, so early choices never strand later packages (§9 nearest-first starvation). An
academy whose next package is infeasible drops out for good (feasibility is downward
closed). Details that were measured:
- Lazy evaluation with a 30% tolerance and a cheap lower bound (one search per resource)
  before re-trying a stale estimate. Strictly cheapest-first was 1.6–3.7× slower for <1%
  better resource-hours.
- When merchants ran out before the resources did, a second pass orders by merchant loads
  first (a per-load penalty on the arc costs; for fixed packages this leaves the routing
  unchanged) and keeps the better plan: +1–2% packages on merchant-scarce worlds.
- Local search (take one package away, refill greedily), budget 150 tentative packages,
  only on worlds with ≤ 40 academies. It brings tiny worlds to the brute-force optimum
  and adds up to +9% packages on small merchant-scarce worlds. On 500/120 it gained
  nothing and cost ~1 s, so it's off there.
- Pruning: **a budget of 25,000 pairs** (2026-12-08). Every source–academy pair within the
  max travel time is kept while they fit; beyond, each source ships to its K nearest
  academies, K the widest that fits the budget (never below 20). K = 12 lost up to 1%
  packages on half-full 500/120 worlds; "K per source ∪ M per academy" lost more, so it was
  dropped. The first rule was a fixed K = 20 above 10,000 sources × academies (#5: the
  user's first account, 63 of 65 villages with an academy, got 58 packages with K = 20 and
  72 with every pair; fixture `academy-heavy.js`). It failed on the user's second account
  (236 villages, 211 academies, most warehouses 400k; fixture `academy-dense.js`): wood is
  its scarce resource (enough for 126 packages) and spread thin (median village ~2k wood,
  46 merchants), so one package draws wood from many villages. K = 20 planned **26
  packages** (the greedy ran out of reachable wood, in 377 of 421 failed tries); every pair
  115 (no cap, last arrival 1:30, 3 s), **85 within 0:30** (23,440 pairs, 1.2 s) or 44
  within 0:15 (11,169 pairs, 0.7 s); K = 40 /
  80 / 120 gave 34 / 66 / 90. Two other rules were tried and dropped: per academy its
  nearest sources until they hold P packages of each resource (P = 16: 46) and leaving out
  academies without room (170 of the 211 have 400k: no change). Bench, budget 25,000 vs K =
  20: same packages everywhere (±1); 500/120 half-full 0.54–0.65 → 0.66–1.06 s, nearly
  empty / few merchants 1.2–1.7 → 2.2–2.9 s (those were already the slow ones), production
  3h and 800/200 +0.05–0.15 s; synthetic resources are spread evenly, so pruning never cost
  them anything. Build mode uses the same budget since 2026-12-10 (§10); balance mode still
  a fixed K above 10,000 pairs.
- **Combined loads** (#15). The flow counts a merchant per 1000 of *one* resource; a
  merchant really carries 1000 of any mix. Each academy's overshoot is trimmed off one
  transport when one carries enough of every resource (so its partial loads share
  merchants), else off the farthest deliveries. Then each source is credited the merchants
  that saves, the greedy goes on, and the result is kept only if it adds packages and every
  source still fits its real merchants (`ceil(total / 1000)` per transport); repeated until
  nothing changes. The saving is at most 2 merchants per academy (the sub-1000 rest of 3
  resources), so it only matters when a package is just short. Measured: +6 packages over
  660 merchant-scarce worlds of 10–100 villages (never fewer), tiny worlds still equal the
  brute force; on 500/120 and 800/200 it gained nothing in 24 cases and cost up to +1.1 s
  on scarce ones, so the refill runs only when sources × academies ≤ 10,000
  (`refillPairsUpTo`; it was pruning's threshold too until the pair budget).
  Bench before → after: 500/120 scarce 0.95–1.72 s → 0.94–1.68 s, typical 14–656 ms →
  13–635 ms (noise), 0.1–0.3% fewer merchants. Real account: 71 packages either way, 1025 →
  1022 merchants, ~90 → ~110 ms. Finer units (100s) were not tried: ~10× the flow.
- **Earliest last arrival: a travel-cap search** (#17). The greedy minimises resource-hours
  and on the way commits to far deliveries that a tighter cap avoids, and a tighter cap can
  even complete *more* packages: on the user's real account (with production) single solves
  gave no cap 71 / last arrival 0:31, cap 25 min 71 / 0:23, 20 min 72 / 0:20, 15 min 69,
  10 min 62. So `solve` repeats the whole solve under caps of 0.85, 0.7, 0.6, 0.5 × the
  first plan's last arrival (skipping a cap the best plan already beats; stopping once one
  loses > 1% packages), then tightens the best plan by 7% up to 2 times while that improves
  it, and keeps the best plan by the order above. The user's max travel time stays the
  upper bound (every tried cap is below it). Not a binary search: packages vs cap is not
  monotone (the 72 above exists only between 19 and 21 min). **Budget**: a new solve starts
  only while the work so far plus the last solve's stays ≤ 4 M Dijkstra steps (counted, so
  it's deterministic; ~5 M/s here, ~0.5 M per solve on the real account). The candidate
  pairs (distances, per-source sort, K-nearest prune) are built once; each solve under a cap
  takes a prefix of each source's list (no distances or sorting again): its setup is linear
  in the edges, far below its Dijkstra steps, so the budget leaves it out. Worlds whose first
  solve takes > ~0.4 s get that one solve, as before. Measured: tiny worlds still equal the
  brute-force package count (400/400); the real account (fixture
  `academy-heavy-production.js`) 71 / 0:31 in ~120 ms → **72 / 0:19 in ~0.6 s** (6 solves).
  Bench, last arrival single solve → search (time before → after): 100/25 6:22, 3:45, 4:19 →
  3:06, 2:56, 3:31 (40–200 → 180–580 ms); 500/120 half-full 2:32, 1:41, 2:26 → 2:09, 1:04,
  2:26 (140–660 → 550–640 ms); mostly full 0:42 → 0:34 on one seed (13–15 → 20–23 ms);
  production max 3h 1092, 1089, 1072 packages → **1093, 1091, 1075**, last 1:21–2:08 →
  1:02–1:29 (70–140 → 260–570 ms); 800/200 1:26, 1:20 → 0:51, 0:55, third seed unchanged
  (200–780 → 700–800 ms); wide map max 2h unchanged (22–48 → 44–79 ms); nearly empty and few
  merchants unchanged, still one solve (0.95–1.67 s). Never fewer packages. Bundle
  81.5 → 83.0 KB (+1.6 KB, not minified).
- Travel time: `round(distance × 360 / speed)` s, `speed` from the world config, no
  `unit_speed` (matches all 64 rows of the real Request-resources page, enc1 speed 3.6).

**Results** (Apple M4 Pro, Node 24; fixtures in `test/package-planner/fixtures/`, bench:
`node test/package-planner/solver.bench.js`):

| Check | (a) greedy + flow | (b) LP + rounding |
|---|---|---|
| Tiny worlds (3–6 villages, 1–3 academies) vs brute force, package count | 3000/3000 optimal | 998/1000 |
| Same, resource-hours (single solve, before the cap search of #17) | 2999/3000 optimal, worst +5% | — |
| 30–60 villages vs LP upper bound | = bound in 13/18; ≤ 2 below (≤ 2.6%), only when merchants bind | its own LP |
| §9 failure fixtures (cluster border, average on full warehouses, nearest-first starvation, small sends dropped, remainder cut) | all optimal | — |
| 100 villages / 25 academies | 30–180 ms; with the cap search (#17) 0.18–0.58 s | dense simplex: 29 s |
| 500 / 120, typical (half-full or full warehouses, max travel set) | 12–610 ms, = upper bound when it's reachable; with the cap search 20–640 ms | dense tableau ~2,400 × 30,000 (≈ 580 MB): not feasible |
| 500 / 120, scarce (nearly empty warehouses, or 0–40 merchants) | 0.9–1.6 s (one solve, also with the cap search) | — |
| 800 / 200 | 0.2–0.8 s; with the cap search 0.7–0.8 s | — |
| Size | ≈ 19 KB bundled, not minified (≈ 9 KB minified), no dependency | + simplex, and still needs (a)'s flow for rounding |

**Mobile estimate**: phone CPUs run this kind of JS ~3–4× slower, so typical worlds take
≲ 2 s and scarce ones 3–6 s. That misses the "≲ 1 s on mobile" wish for scarce worlds.
The cap search (#17) keeps that ceiling (its budget is ~0.8 s here, ~3 s on a phone) but
fills it: the user's real account goes from ~0.4 s to ~2 s on a phone.
The popup should show a *Calculating…* state and run the solver after a paint (#5).

Acceptance on large worlds: the count is reported against a cheap upper bound
(resources and warehouses only). Typical worlds reach it. On scarce worlds the bound
ignores merchants and distance, so the gap there isn't a solver gap: the LP bound on
30–60 village worlds shows ≤ 2.6%.

## 6. Settings (per world, localStorage, in-popup UI — Library requirement)

Rows per script, top to bottom (`core/settings.js` `formRows`):

| Setting | Default | Scripts |
|---|---|---|
| Building time to cover / Next run in | 1:00 / 8:00 (`targetSeconds`, required) | build / balance |
| Max travel time | empty: packages 0:15 (2026-12-08; was none), building its target (§10), balance none | all |
| Reserve per resource (wood/clay/iron) | 0 | all |
| Merchants to keep home | 0 | all |
| Sender group | all | all |
| Receiver group | all | all |
| Collect for X new nobles | empty = as many packages as possible | packages |

**Not settings** (2026-12-10, §0): the warehouse buffer is always 2% (`BUFFER_PCT`: room
kept free on top of the production margin, so what arrives fits) and production until
arrival is always counted (§5). Turning it off only helped when another script spends
the target's resources; nobody needs either.

Export/import and schema migration follow timetool2's `settings.js`.

**Groups** (#10, `core/overview.js` `groupMenu`, `core/model.js`):
- The group list comes from the group menu every overview renders
  (`.group-menu-item[data-group-id]`, 0 = all; names without the `[ ]` / `> <`), read from
  the Production overview Calculate fetches anyway: **0 extra requests**. It is saved with
  the settings, so the dropdowns are filled on the next open; before the first Calculate
  they only offer *All*. A group that no longer exists shows as `#id` in the settings line.
- Membership: a non-*All* group costs **one** extra request (Production overview with
  `&group=<id>`, its rows = the members); sender = receiver group is read once. The solver
  input is filtered, not the overviews: villages outside the sender group get
  `sender: false`, academies outside the receiver group are no target (and do not count in
  "storable now"). Receivers stay limited to academy villages.
- TW remembers the last group asked for (sticky, server side), and Request resources only
  accepts sources from the current group (test checkpoint 3 sent fine with group 0). So the
  group reads come **first** and every later read (Production, Buildings, Trader) uses
  `group=0`: the player is left on *All*, as every Calculate already did before groups.

## 7. Sending

- **Primary: one row per target via Request resources** — one click fills one academy
  from all its planned sources:
  `TribalWars.post('market', {ajaxaction:'call', village: targetId},
  {'resource[<srcId>][wood]': n, 'resource[<srcId>][stone]': n, 'resource[<srcId>][iron]': n, …})`
  (as used by approved scripts: lllll llll's balancer, Shinko's request script).
- **Fallback: one row per transport** (source → target) via
  `TribalWars.post('market', {ajaxaction:'map_send', village: srcId},
  {target_id, wood, stone, iron})` (Shinko's Warehouse Balancer), when the request
  path fails or is unavailable.
- After a click, **lock all buttons ~200 ms, then focus the next row's button**, so the
  next Enter press sends the next row. Sent rows are marked done. Failure: see §1.
- **One Enter press = one action (Script Library review, 2026-12-18).** Rejected #2260 and
  #2262 asked to "require releasing Enter before each further delivery" and to remove the
  instruction to hold it. The popup cancels Enter's key repeats (`event.repeat`) and any
  Enter before the last one was released (keyup on the document; window blur releases too).
  Checked in Chrome with trusted key events (DevTools `Input.dispatchKeyEvent`): one press
  held with 20 auto-repeats = 1 click, without the guard 21. The approved #2139 already let
  a held Enter walk the list (stopping at a game error); the reviewers only flagged it once
  the description and changelog of #2260 advertised holding Enter.
- **Strictly one request at a time (#19).** The next button unlocks once the previous
  answer has arrived *and* the ~200 ms lock is over, whichever is later, so every pre-check
  uses the game's latest numbers. This holds for fallback rows too, and *Send village by
  village* and Recalculate stay disabled while a request is pending (so every answer
  belongs to the plan on screen; a new plan re-reads the overviews after it, so it needs no
  numbers from the old plan's answers). Focus moves on when it unlocks (also after a game
  error, §1).
- Never one request per merchant; a row carries all three resources and N merchants.
- Implemented (#6, `core/send.js` + `ui/popup.js`): `call` body is `target_id: 0` +
  `resource[src][wood|stone|iron]` for every source (zeros included). Outcomes: success
  (toast `response.success ?? .message`), game error (message on that card; offers that
  card's fallback rows; the other cards keep sending), HTTP error (`onError(xhr)`), bot
  protection (`onError()` without argument), no answer within 10 s (TW calls no callback
  on 429/503). Every failure but a game error greys out the rest (#19). `k of n sent` counts a failed card whose fallback rows were
  all sent. Smoke test:
  `node test/package-planner/send.smoke.mjs` (headless Chrome, stubbed `TribalWars.post`).
- **Pre-check with the game's numbers (#16, `checkCard` in `core/send.js`).** A successful
  `call` answers with `transport_info[]` per source (`village_id`, `resources_left`,
  `traders_free`; verified live). The popup keeps the latest per source and, after each
  answer, checks every card not sent yet. A source short on resources or merchants sends
  what it has, in whole merchant loads (excess off its largest share first: small amounts
  are the package-completing top-ups); less than one load drops it from the card. The
  card then says `Reduced: N packages may be short` (N = the most packages any one
  resource's cut covers, rounded up: a package needs all three; capped at the card's
  packages) and its one click sends the trimmed body. No source left
  = the card is skipped (`– Skipped`, greyed, moved down, no request). No extra request:
  only answers already received are used (one request at a time, so that is always the
  latest answer). The user's limits hold here too: a source
  may send what the game reports above its reserve per resource, with the free merchants it
  reports minus the merchants to keep home (they are limits the user set, not only what
  the game would refuse). A failed card's fallback rows (`fallbackRows`, into that target
  only) are checked the same way when the user opens them and again after every answer; a
  row not clicked yet is rebuilt (trimmed, or skipped when nothing is left), a clicked row
  keeps what it sent. An answer without numbers for a source it sent from (`map_send`:
  shape unverified; read defensively, `transport_info` used when present) leaves that
  source's last known numbers (the game's latest report, else the overview snapshot)
  minus what was sent and its merchants (`leftAfter`), so later pre-checks see it. Smoke
  scenarios `precheck`, `fallback-precheck`, `fallback-recheck`, `map-send-left` and
  `failure-record` (stubbed game with real per-source stock below the overview);
  `game-error-twice` and `recalc-pending` for the stops.

## 8. Out of scope

Storing packages, minting, training nobles, any auto-send/auto-repeat, external calls,
the Premium Exchange.

**Later (not v1):** "prefer villages that are almost full" option; pre-filling academies
with spare merchants after complete packages; more languages; store-and-refill within one run.

## 9. Why not the existing balancers

The player used lllll llll's resources balancer (`resBalancer.js`). Its planning:
k-means clusters that resources never cross; balancing towards the cluster *average* (when
most villages are full, nothing counts as surplus, so merchants stay idle and full warehouses
stop producing); targets filled one by one from their nearest sources (early targets eat the
nearby surplus); sends under 700 dropped and remainders cut after they were already taken
off the books. It also calls `api.counterapi.dev` with the player id. Other approved
senders (Shinko's balancer and minting sender, SaveBank's Advanced Resource Sender) are
greedy as well; none maximises account-wide packages.

Its **construction mode** (resources for X hours of Account Manager building; reviewed
2026-11-21) fails the same way and more: defaults (hours 0, average factor 1) make it a
plain equaliser, and any factor > 0 stacks the build cost on top of the average; under
scarcity every receiver gets the same fraction *per resource*, so no village can afford a
whole step; production is ignored; templates are matched by untrimmed name, so a mismatch
silently gives a village zero demand; the queue's finish time is parsed from translated
"today at" text (a failed parse is `NaN`, the stop condition never fires and the village
asks for its whole template); paused villages count as managed. Its build-time formula is
right (§10).

## 10. Build mode (in design, 2026-11-21)

An option next to packages: instead of filling academies, give every village the Account
Manager develops enough resources for **its next X of building** (default **1:00**). Same
transport machinery as §5 (global plan, travel cap, whole merchant loads, in-flight,
warehouse limits, production until arrival, §7 sending); only the demand and the objective
change.

**Demand.** One unit = one **build step** (one level of one building), all three resources
together, all-or-nothing, and only for *that* village. Steps are **ordered**: a village
offers only its next step; once covered, the following one becomes its candidate. A
partial merchant is allowed when it completes a step (as for packages). A step needing
more of a resource than the warehouse holds ends that village's chain (the AM would build
the warehouse first).

**Covered time** of a village = remaining time of its current build queue + the build
time of the steps its stock (+ production until arrival, + deliveries) pays for, in
template order, up to the target.

**Objective (locked 2026-11-21).** Repeatedly fill the village with the **lowest covered
time**, one step at a time (so 50 empty queues are served round-robin, one step each).
Ties: fewest resources per build-minute gained (cheap minutes win under scarcity), then
village id (deterministic; the walk is left out: it needs a flow evaluation per tie, and the
flow already routes each step from the nearest sources). Stops when every village reaches the target
or nothing more is feasible. Not "empty queues first, then fewest points": one big empty
village could eat a 100k step that would run ten small queues for an hour, and points-first
starves everyone but the smallest. Small villages already go early (their minutes are
cheap). A "Prioritize smaller villages" checkbox is deferred until a live run asks for it.

**Givers.** Every village in the sender group; a managed village exports only what its own
steps don't need (using its own stock is free, so the flow prefers it anyway).

**Data** (all read-only; ≈ 2 + templates-in-use requests on top of §4):

| What | Source |
|---|---|
| Managed villages, template per village | `am_village&page=-1` (the `[all]` link; all 156 villages on one page, enc1). Row: village id = `input.am_village_edit[value]` (= `span.village_anchor[data-id]`); template = 2nd cell, **plain text** (no id); status cell holds the `Pause` link `…action=village_status&village=<id>&status=1&h=…` |
| Template steps | `am_village&mode=queue&template=<id>`: `.sortable_row[data-building]`, `.level_absolute` (from the old script; id = the `select[name=template]` option value) |
| Current levels + queued steps | Buildings overview (already read): `.upgrade_building.b_<name>` levels; queued steps from the `.queue_icon img` file names (language-independent) |
| Costs, build times | `/interface.php?func=get_building_info` (public, cache per world) |

- **Active = the row has a link with `action=village_status` and `status=1`** (seen on an
  Active row). Rows without it (Not managed; Paused, whose *Continue* link has no `status=`,
  seen live 2026-12-10) get no demand and can only
  give. Never read the translated status text. The link is an action: never requested.
- **Template matching by name**, trimmed, allowing the dropdown's ` (System)` suffix. A
  name matching no template is a **visible warning**, never silent zero demand.
- **Build time** (verified to the second on enc1, HQ 23: HQ→24 1:39:40, workshop→3 0:01:28,
  market→17 1:24:04, farm→30 6:17:56, hiding place→3 0:00:26):
  `round(build_time × 1.2^(L−1) × 1.05^(−HQ) × c[L])`, `c` = the old script's 30-entry
  correction table (`c[3] = 0.112292` … `c[30] = 1.056291`).
  `get_building_info`'s `build_time` **already includes world speed** (main 250 = 900/3.6):
  don't divide again. **Checked on 25 enc1 HQ pages (2026-11-22, 60 points)**, which fixed
  three things:
  - **HQ = the level when the step starts**: queued HQ upgrades count (9 points at "HQ 21/23"
    matched exactly at HQ 24, with HQ 22–24 queued). The chain already did this.
  - **Levels 1–2 build in seconds**: hiding place → 2 takes 0:00:02 (the old table had
    `c[1] = c[2] = 1`: 3:35). Now `c[1] = c[2] = 0.0095` (from that building; level 1
    assumed the same, short is the safe side).
  - **Academy → 3** has its own correction **0.35722**, exact at HQ 22, 23 and 24 (7:57:43,
    7:34:58, 7:13:18; the table's 0.112 gave 2:23:01). Academy levels 1–2 are unmeasured.
  All 60 points now match within a second (garage → 11: 1 s, table precision).
- **Queue finish time = computed** from the queued steps with the formula above, not parsed
  from "today at 21:32" text. It overestimates (the first step is partly done), so a
  village gets slightly less than its target: the safe side.

**Settings (decided 2026-11-21).** Same popup, cards and send flow. The Calculate button
became **two plan buttons, *Plan noble packages* and *Plan building***: one click picks the
mode and plans (user: the mode must not hide behind *edit*); the last one used is
highlighted and saved (`mode`), and the collapsed line shows that mode's settings. The
build target (default 1:00) is a row in the settings table, next to the noble target. *Count production until
arrival* and the warehouse buffer (2%) apply as in package mode, production on by default.
No combined "build first, then packages" mode in v1: run Build, then Packages; the first
plan's transports are in flight for the second (§4), so nothing is sent twice.

**Farm rule (decided 2026-11-21: modelled from the template, 0 extra requests).** The
template page has one setting, *Prioritise farm upgrade at: Less than N% population
available* (checkbox `farm_upgrade_toggle` + `select[name=population_upgrades]`, value N;
user's *Classic*: on, 10%). No warehouse setting exists. With farm < 30 the next step is
the farm when (a) the setting is on and free population < N% of the farm's capacity, or
(b) the next template step needs more population than is free (the HQ page's "The Farm is
too small"; per-level population from `get_building_info` `pop`/`pop_factor`). Population
used/max comes from the Production overview. Example, enc1 village 075 (population
20476/20476, HQ 23, farm 29, *Classic* targets HQ 24 / farm 30): next step farm → 30, then
HQ → 24. Farm capacity: `floor(240 × 100^((L−1)/29))` (level 25 10848, 29 20476, 30 24000
on real pages; the usual `240 × 1.172103^(L−1)` rounds level 25 to 10849).

**Warehouse rule (2026-11-25).** No template setting, but the Account Manager schedules
the warehouse by itself when the next step costs more than the warehouse holds (user,
enc1). Modelled like the farm rule: before a step (farm-rule steps too) with any resource
over the current capacity, warehouse levels go first until it fits. The chain only ends
(`storage`) when the warehouse is at its maximum. Queued and planned warehouse levels raise
the capacity for the steps after them. Capacity: `round(1000 × 1.2294934^(L−1))` (levels
22, 24, 25, 26, 27 and 30 exact against enc1's Production overview). Exact trigger
(costs > capacity, or with a margin) not verified. Deliveries still fit the **current**
warehouse (solver's warehouse limit): the warehouse step gets its resources now, the step
it makes room for waits for a later run.

**Implementation (#20).** `core/building-info.js` (config + formulas), `core/parse-am.js`
(list + template page), `core/build-chain.js` (template walk, queue, farm rule; cut at the
target), `core/build-model.js` (overviews + AM pages → solver input), `core/build-solver.js`,
`buildPlanView` in `core/plan-view.js`; the levels and queue come with the Buildings overview
(`parse-buildings.js`), population with the Production overview (`order=pop`).
- **Solver**: the §5 flow network (`FlowNetwork` exported from `solver.js`), pruning by
  §5's pair budget (`widestK`, 25,000 pairs; a fixed 20 nearest until 2026-12-10, see
  "Submission" below). An AM village in the receiver group ships only its surplus beyond ALL its
  steps up to the target, planned or not. The first version
  kept only the planned steps' share, so on enc1 (2026-11-25, All → Unfinished Clay)
  receivers short of clay shipped their wood and iron out while below 4:00. Steps its
  warehouse can't hold yet count too: on 2026-11-26 village 165 (Warehouse 22 queued before
  Clay pit 30) shipped its wood, clay and iron out while it waited. On top of that a
  receiver's surplus is the last resort: each unit it ships costs more than the longest
  route, so senders outside the receiver group go first.
  Each village first takes the steps its own stock pays for; then lowest
  covered time first. A step is a demand of whole units per resource; the overshoot is
  trimmed off the deliveries (as §5), so a partial merchant only completes a step.
- **Production credit** (setting on): toward step i counts what the village makes until
  the earliest a transport could arrive (its nearest candidate trip), never past the step's
  start `start_i = queue + Σ earlier steps`. No pins, no circularity (unlike §5's #18).
  First version (2026-11-21) counted until `start_i`: enc1 village 046 was 2,826 wood and
  clay short of Stable 18 with the barracks ending in 17:51, and production would catch up
  to the second, so it got nothing. The Account Manager only queues once the resources are
  there, so that leaves no margin (fixed 2026-11-22). A shortfall the village produces
  within a minute is no transport (re-planning right after sending left 1–4 short: the
  production estimate's rounding; 2026-11-23).
- **Warehouse**: own + in-flight + deliveries + production until the delivery arrives ≤
  storage × (1 − buffer). Per step count the longest trip that still fits follows from that.
  Senders farther away are closed for that village (`setCap` 0 on its ship arcs, reopened
  on rollback). A step fits when its nearest sender is close enough. The first version
  used the longest candidate trip of any sender, up to the 4:00 travel cap. On enc1
  (2026-11-26) that kept village 173's Clay pit 26 out of the plan (needs 25,586 wood,
  warehouse 27,266) although senders minutes away could bring it. The random-world check
  validates the warehouse with the farthest delivery actually planned.
- **Not in v1**: §5's travel-cap search (#17), combined loads (#15), local search and the
  work budget. Random worlds (300, `build-solver.test.js`) all validate.
- Cards: `Building covered: 0:12 → 1:03`, `pays for Farm 22, Headquarters 24`; the reduced
  note has no count. Building names are the game's own (2026-12-10): the Buildings overview's
  column headers carry them as image tooltips (`<img src="…/buildings/snob.webp"
  data-title="Academy">`, `title=` before TW's tooltips take it over), read with the overview
  every plan reads anyway; the English/Dutch table is the fallback, then the key.
  Smoke scenario `build-mode` in `send.smoke.mjs`.
- **Travel cap** (2026-11-22): without a max travel time set, build mode caps trips at its
  target (a step is due within that time; a later delivery leaves the village waiting).
  The collapsed line shows it (`Build 1:00 · Max 1:00 · …`); a set max travel time wins.
  Kept after a measurement (2026-12-10; the dense 236-village account, 30% synthetic AM
  villages, target 1:00, 3 seeds): villages reaching the hour at a cap of 0:15 / 0:30 /
  0:45 / 1:00 / 2:00 = 50 / 81 / 86 / 86 / 86 of 86 (cheap steps; similar on the other
  seeds). With expensive steps, 0:15 covers about a third less building time and nothing
  changes from 0:45 up. The median trip stays 0:05–0:10 at every cap (nearest sender
  first) and at most 5 villages wait > 0:15 for their first delivery, so a longer cap adds
  only the few long trips that would otherwise leave a village with nothing.
  Package mode had no limit; since 2026-12-08 it caps at 0:15 when none is set (§6, the
  player's choice): on the user's 236-village account 44 packages within 0:15, 85 within
  0:30, 115 at 1:30 (§5 pruning). The player sets a longer time for more.
- **Why below the target** (2026-11-22): one summary line per reason, e.g. `6 villages
  below 1:00: template finished`. Reasons, most actionable first: not enough resources or
  merchants within the travel time (the next step can't be routed), the next step doesn't
  fit the warehouse, the farm is full and at its maximum, template finished, a building the
  world doesn't know.

**Paste test (enc1, 2026-11-21):** *Plan building* planned without errors and every card
was requested; the user reports it works. Not checked separately: the build queue read
from the Buildings overview (queue icons). **Second run (2026-11-22)** found two villages
left short: one had a stale Account Manager template (fixed by refreshing it in the game,
not a script bug); the other had a queued step with seconds left, counted as hours (the
queue-length bug above, fixed; the third run sent 7 more cards and read every queue's end
time: no "not readable" warning, so the queue icons and tooltips parse live). Reading each village's HQ for the AM's own next order was
rejected: one request per AM village (~13 s for 65) is too slow.

**Submission (2026-12-10).** What the AM Resource Planner got to match the approved
planner (§0):
- **Pair budget.** The fixed 20 nearest targets per sender (above 10,000 pairs) failed the
  way it did for packages (§5 pruning). Bench: the 236-village account (`academy-dense.js`)
  with 7 of 10 villages under the Account Manager, 12 seeded steps each, 1:00 target:
  villages reaching the hour 27/27/21 with 20 nearest → **63/62/55** with the budget (every
  pair 60/68/58), covered time gained +18/+26/+22 h → +80/+82/+80 h, 15–20 ms → 160–220 ms.
  Synthetic (resources spread evenly, so pruning cost little there): 500 villages / 350 AM
  nearly empty 0.42 → 1.24 s (every pair 2.9 s), same covered time; 800/500 0.08 → 0.10 s
  (full) and 0.7 → 1.4 s (nearly empty, +10 h covered; every pair 7.6 s). Test: "dense real
  account" in `build-solver.test.js`.
- **Stack overflow**: `Math.max(0, ...edges)` over every pair (~400k on 800/500 without a
  budget) threw; now a loop.
- **Dutch** as the planner: every label in `strings-build.js`; the two warnings a player
  can act on (a template name the dropdown doesn't know; no village to plan for) moved from
  `build-model.js` to the entry and its labels. No Account Manager village in the receiving
  group: the summary says so instead of "0 of 0 … have 1:00" (smoke `build-no-am`); smoke
  `build-nl` checks the Dutch popup and the header names. Diagnostic warnings stay English,
  as in the planner.

**Seen live** (nothing open):
- 2026-12-10 (enc1, `am_village&group=0&page=-1`, one GET): 249 rows of 249
  villages, so group 0 lists every village on one page. 70 "Active ( Pause )" with a
  `status=1` link; 1 "Paused ( Continue )" whose `village_status` link has **no** `status=`;
  178 "Not managed" with no `village_status` link. So a paused village is not planned for;
  parse-am.test.js and the smoke fixture use that markup. (The template page's
  HTML and the dropdown's template ids were confirmed by the 2026-11-22 diagnostic:
  `li.sortable_row[data-building]`, `.level_absolute` "(Level 10)", `farm_upgrade_toggle`
  + `population_upgrades` value 10 selected, template id 6051 read and fetched.)

## 11. Balance mode (2026-11-28)

**Why.** Clay pits pushed hard (build mode) fill their warehouses faster than the Account
Manager's own balancer moves the clay out; when there is no clear goal yet (build mode,
minting), a full warehouse wastes production. Balance mode moves resources *proactively*.
Third button, **Plan balance**; same pages as every plan (Production, Buildings, Trader
overviews), same cards, Request clicks and limits.

**Goal: no warehouse fills up before the next run.** One setting, *Next run in* (h:mm,
default 8:00, the player runs it a couple of times a day): the horizon H.

**Rule — every village full at the same moment, as late as possible.** Per resource the
*account level* T is when every village would be full if the stock were spread perfectly:
Σ clamp(room − production·T, 0, room) = Σ held, over the villages in the sender or receiver
group (room = warehouse minus the buffer; held = stock + on the way; production estimated
from the mine levels as in §10). A village's *level* is room − production·T: a big producer
sits low, a small one high. Then, per resource:

- **When to send:** only a village (sender group) that is full before H. Everything else
  stays put, however unbalanced: no churn.
- **How much:** down to its level (the most time per trip), whole merchant loads, above
  the reserve, at-home stock only. In two tiers: the loads that keep it past H first, the
  loads down to its level after, so short of merchants or room every village gets past H
  before any goes further (and a village's merchants go to the resource that fills first).
- **Where to:** receiver-group villages up to their level and never above
  room − production·H (they must not fill before the next run themselves), nearest first.
  A trip may take at most max(H, T) — what they accept leaves room for their production
  that long. A village never sends and receives at once. **Emptier first** (2026-11-28,
  the player asked whether it also finds villages that are really low): it doesn't send
  *to fill* low villages (that is equalising, and churn), but where surplus goes, a
  receiver's room counts in four bands of its level (0-25% … 75-100% full after the load),
  each band costing a third of 10 fields more: an empty village wins over a nearly full one
  up to 10 fields farther. Only where, never how much.
- **When it can't help:** T before H means the account is full of that resource before
  the next run: moving only delays it (it still ships what delays it, into room that stays
  safe until H) and the summary says "spend it" (build, mint). Other reasons a village
  still fills up are named per village: not enough merchants (an upgrade-the-market hint),
  no room within reach, the reserve, or less than one load above its level.

**Solver** (`core/balance-solver.js`): one min-cost flow on the §5 network,
S → V_s (merchants) → P_sk (surplus, tiered) → R_rk (distance) → Z (room) plus an
"unshipped" arc S → Z at a cost above any route; Z demands all surplus. So it ships as much
as fits along the nearest routes in one resolve (K-nearest pruning as §5). Summary: villages
that fill up before H and how many no longer do, last arrival, "every village full in" per
resource, the ones that still fill up per reason; cards: "Full in 20:22 after arrival" of
the receiver (past H by construction). The first version showed before → after ("21:57 →
20:22"): it read as a warning, while a receiver filling a bit sooner is the point.

**Not in v1:** combining with build mode (balance surplus into the villages that will
spend it), a fairness order between senders when room is scarce (it maximises the loads
shipped, then distance and emptiness), a trigger for villages that are low.

## User test checkpoints (non-blocking)

The user has no way to hand us live pages up front, so three paste tests on their world
validate what can't be checked offline. Other work carries on; results come back as fixes.

1. After the tracer bullet: do the parsers read the real Production/Buildings overviews?
   (check the "storable now" number)
2. After the plan cards: is the plan plausible; do travel times match the market page?
3. After sending: one real, small send; record what the game returns.

## Review audit (#13)

`test/package-planner/bundle-audit.test.js` bundles the planner with the real build options
and checks the shipped text on every `npm test`:
- **No external hosts**: no absolute or protocol-relative URL, no XMLHttpRequest /
  `$.ajax|get|post` / getScript / sendBeacon / WebSocket / EventSource / `import()` /
  `eval` / `new Function`, no script/img/iframe/link element created; the only paths
  requested are `/game.php` (incl. `game_data.link_base_pure`) and `/interface.php`
  (world config).
- **Throttle**: exactly one `fetch(` (`fetchText`) and one `TribalWars.post(`
  (`postMarket`), both inside `queue.add`; the planner's queue has `minIntervalMs: 200`
  (≤ 5 requests/s; the spacing itself is unit-tested in `test/queue.test.js`) and
  `maxAttempts: 1`: nothing is retried automatically (Script Library review, 2026-12-18:
  "replace automatic read retries with a manual Retry button"). A failed read shows the
  error with a **Retry** button that runs what failed once per click (opening the popup:
  the world config and the opening totals; a plan: the plan's reads again). Market posts
  never retried either (they always resolve with an outcome).
- **One key press = one action**: Enter's repeats are cancelled until it is released, no
  instruction to hold Enter, and the bundle never clicks or dispatches events itself.
- **Banner** on top (one click = one action, read-only, ≤ 5 requests/s, no external
  calls), strict mode, one IIFE, no module syntax, parses as a classic script, not minified.
Result on #13: all pass. Click lock 200 ms + one request per click: `send.smoke.mjs`.

## Script Library / forum submission

**Approved:** the Noble Package Planner from `503cce9`, revision #2139 (§0).

**Rejected 2026-12-10, both for the same two points:**
- Noble Package Planner update #2260: "Please require releasing Enter before each further
  delivery and remove the instruction to hold the key. Replace automatic read retries with
  a manual Retry button."
- AM Resource Planner #2262 (`aeebe46`): "Please block successive deliveries while Enter is
  held and require a new key press. Also replace automatic read retries with manual Retry."

Fixed 2026-12-18 (§7, Review audit): one Enter press = one card, a failed read shows a
Retry button, nothing retried automatically. #2139 already let a held Enter walk the list
and retried a failed read once; it was approved like that. FarmGod (NL Library,
`FarmGod_208446.js`, registered to `nl.tribalwars@coma.innogames.de`) still sends a farm on
every Enter keydown, key repeats included, and retries reads up to 3 times (twLib).

### Noble Package Planner: the update to submit (`dist/package-planner.js`)

Description (BBCode, the form's layout; updated to the current labels and settings: the
old one still named *Calculate plan*, *Send* and two removed settings):

```
[b]For classic worlds (resource packages, not coins). Premium Account required.[/b]

Fills your academy villages with as many complete noble packages as possible. It plans market transports between your own villages across your whole account, not village by village.

[b]How to use[/b]
1. Run the script on any page. A popup opens.
2. Adjust the settings if you want, then press [b]Plan noble packages[/b].
3. You get one card per academy village: how many packages it can store once everything has arrived, where the resources come from, and when the last merchants arrive.
4. Press each card's [b]Request[/b] button. It sends the game's own "Request resources" for that village. On a computer, Enter works too: one press sends one card. If the game refuses a card, that card offers one transport per click instead.
5. When the resources have arrived, store the packages yourself in Academy > Store.

Transports already on the way are counted, so you can run it again at any time. On a coin world it shows a message and does nothing.

[b]Settings[/b] (in the popup, saved per world in your browser)
- Max travel time (default 0:15)
- Sender group and receiver group
- Nobles to plan for (empty = as many packages as possible)
- Reserve resources (wood/clay/iron)
- Reserve merchants

[b]Rules[/b]
- One click or one Enter press is one action, and buttons lock for 200 ms after each one. Holding Enter sends nothing more.
- Nothing is sent, stored, minted or trained automatically.
- Nothing is retried automatically: if reading fails, a Retry button tries again.
- It only reads your premium overviews, the world config and, with a noble target, one academy page. All of these come from TribalWars, at most 5 requests per second.
- It makes no requests to other sites and uses no cookies.
```

Change log (plain dashes, as the form shows them):

```
Fixes for the review of #2260:
- One Enter press sends one card; holding Enter sends nothing more. The tip above the cards now says to press Enter for the next card.
- A failed read is no longer retried automatically: the error shows a Retry button.
- Two refused cards in a row no longer stop everything: each card is its own click or key press, so each refusal shows on its card.
Changes since the approved version:
- More packages on accounts with many academy villages.
- Max travel time defaults to 0:15.
- An academy's own production counts until its last transport arrives.
- Faster on large accounts: the work budget plus "trial first" (6.6 → 2.8 s and 4.8 → 2.6 s on a 247-village account, same packages).
- No card for a village only a few units short.
- Incoming transports are read correctly, and that list is no longer read twice.
- After a refused card, the focus moves on to the next card.
- The opening screen shows total resources and production.
- Simpler settings: two columns, the game's own tooltips, folded by default.
- No green box after a Request.
- One scrollbar, and no sideways scrolling.
- Dutch on tribalwars.nl.
- The debug output in the parsers is removed.
```

### AM Resource Planner: resubmit (`dist/am-resource-planner.js`)

Categories Account Manager + Resources and trading; requires Premium Account + Account
Manager; no user data. Description (BBCode, lists as plain dashes):

```
Plans market transports between your own villages so every village the Account Manager develops can pay for its next hour of building (setting), planned for all villages at once, not one by one.

Open it from the quickbar on any page and press [i]Plan building[/i]. It reads each village's construction template and build queue, works out the next steps the Account Manager will build (including its farm and warehouse rules), and gives the villages with the least building covered their next step first, so no village is left waiting while another gets hours. You get one card per receiving village: its building time covered before → after, the steps the resources pay for, and when the last merchants arrive. Each card has one button that sends TW's own [i]Request resources[/i] for that village (fallback: one transport per click). On a computer, Enter works too: one press sends one card. Building stays with the Account Manager.

[b]Rules[/b]
- One click or one Enter press = one action; buttons lock 200 ms after each one. Holding Enter sends nothing more.
- Nothing is sent, built or queued automatically.
- Nothing is retried automatically: if reading fails, a Retry button tries again.
- It only reads your premium overviews, the Account Manager's construction list, the templates in use, the world config and the public building config, all from TribalWars, at most 5 requests per second. No external calls.

[b]Settings[/b] (saved per world)
- Building time per village (default 1:00)
- Max travel time (default: the building time)
- Resources and merchants to keep home
- Sender and receiver group

English, and Dutch on tribalwars.nl. Source: readable, not minified.
```

Change log:

```
Fixes for the review of #2262:
- One Enter press sends one card; holding Enter sends nothing more.
- A failed read is no longer retried automatically: the error shows a Retry button.
- Two refused cards in a row no longer stop everything: each card is its own click or key press, so each refusal shows on its card.
```

The Warehouse Balancer (`dist/warehouse-balancer.js`) is not submitted yet; it has the same
fixes. Each script's banner (`build.mjs`) is the reviewer text.

ScriptAPI author: `markwalet`, `scripts@tw-tracker.net` (`AUTHOR` in
`src/package-planner/bootstrap.js`).

## Open / verify on a live page

Verified on the player's world (enc1, 2026-10-30):
- `ajaxaction=call` with the current payload (`target_id: 0` + `resource[src][res]`, no
  `select-village`) works: green "The resources were shipped". Response:
  `response.success` (message), `response.transport_info[]` per source (`resources_left`,
  `needed_trader_capacity`, `traders_free` number, `traders_total` string),
  `response.total_incoming_res` (HTML amounts, `last_arrival` epoch s, `arrive` text), plus
  the target village's `game_data` (merged by TW's `handleResponse`).
- Merchant capacity 1000: `needed_trader_capacity: 1000` for one merchant.
- Overview parsers read all 65 villages correctly (test checkpoint 1; fixtures in
  `test/fixtures/package-planner/`).
- The plan was judged plausible by the player (test checkpoint 2); travel-time formula
  checked on a saved Request-resources page (§5).

Still unverified:
- The `map_send` fallback path on a live page (response handled defensively).
- Paging with more than 1000 villages (the "all" view vs paged reads; unit-tested only).
- The bot-protection path (`onError()` without argument / captcha), live.
- Mobile on a real phone (checked headless at 360 px in `send.smoke.mjs` only).
