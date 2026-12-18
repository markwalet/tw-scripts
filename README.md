# tw-scripts

Userscripts for [TribalWars](https://www.tribalwars.net). The main one is the
**Noble Package Planner**.

## Noble Package Planner

For **classic worlds** on the international (`.net`) servers: worlds where nobles are paid
with resource packages stored in the academy, not with minted coins.

The planner reads your villages and plans market transports between them so your academy
villages end up holding as many **complete noble packages** as possible. You send the
transports from its list; when they have arrived you store the packages yourself in
Academy › Store.

### The hard line

It is a transport aid, not a bot.

- **One click = one action.** Every button sends one market request for one target, and
  only when you click it. On a computer, one Enter press sends the next card; holding Enter
  sends nothing more.
- **It never sends anything automatically.** Nothing is retried (a failed read shows a
  Retry button), repeated, stored, minted
  or trained by the script.
- **Read-only fetches.** It reads your premium overviews, the public world config and (only
  with a noble target) one academy page, through one queue of at most 5 requests per second.
- **No external calls.** Everything stays on your TribalWars world.

### Requirements

- A premium account (the data comes from the premium overviews).
- A classic world. Coin worlds are refused with a message.

### How to use it

1. Build `dist/package-planner.js` (see below) and add it to your quickbar, or paste it
   into the browser console on a TribalWars page.
2. Run it on any page. A popup opens with the settings at the top.
3. Adjust the settings if you want, then click **Plan noble packages**. The popup shows how
   many packages you can store after everything arrives, and one card per academy village.
4. Click each card's **Request** button (or press Enter, once per card). A card the game refuses shows the
   game's message and offers to send village by village instead. If a captcha or error
   stops everything, refresh, solve it and run the planner again: transports already on
   the way are counted.
5. When the resources have arrived, go to **Academy › Store** and store the packages.

### Settings

Saved per world in your browser.

| Setting | Default |
|---|---|
| Max travel time | 0:15 (a longer time gives more packages, arriving later) |
| Reserve per resource (wood/clay/iron) | 0 |
| Merchants to keep home | 0 |
| Sender group / receiver group | all |
| Collect for X new nobles | empty: as many packages as possible |

Always counted, not settings: each academy's own production until its last transport
arrives, and 2% of its warehouse kept free so everything that arrives fits.

## AM Resource Planner

For every village the **Account Manager** develops: it plans market transports so each one
can pay for its next hour (setting) of building. It reads each village's construction
template and build queue, works out the next steps the Account Manager will build
(including its farm and warehouse rules) and gives the villages with the least building
covered their next step first. Same rules as the Noble Package Planner: one click = one
action, read-only fetches (premium overviews, the Account Manager's construction list, the
templates in use, the world and building config), at most 5 requests per second, no
external calls.

1. Build `dist/am-resource-planner.js` and add it to your quickbar.
2. Run it on any page and click **Plan building**. The popup shows how many Account Manager
   villages have the building time covered after everything arrives, why the others don't,
   and one card per receiving village (covered time before → after, the steps it pays for).
3. Click each card's **Request** button (or press Enter, once per card).

| Setting | Default |
|---|---|
| Building time per village | 1:00 |
| Max travel time | the building time |
| Reserve per resource / merchants to keep home | 0 |
| Sender group / receiver group | all |

English, and Dutch on tribalwars.nl. Needs a premium account; any world type.

## Warehouse Balancer (not submitted yet)

From the same source, with the same rules and its own settings
(`dist/warehouse-balancer.js`): moves surplus out of villages whose warehouse fills up
before your next run (setting, default 8:00).

## TW Tracker Link (submitted 2026-12-18, awaiting review)

A quickbar link to the matching page on [tw-tracker.net](https://tw-tracker.net)
(`dist/tw-tracker-link.js`). One click opens one new tab:

| You are on | It opens |
|---|---|
| a player's profile | that player on tw-tracker |
| a tribe's profile | that tribe |
| a village's info page | that village |
| the map | the world's map |
| any other screen | your own player page |

Every link ends in `?utm_source=quickbar`, so tw-tracker can count visits from the
quickbar.

- **What it reads:** from `game_data`, the world code, the screen and your own player id;
  from the page's URL, the `id` of the profile you are looking at. Nothing else.
- **What it sends:** nothing. It makes no requests (it does not even call
  `ScriptAPI.register`, which posts to the game), sets no cookies and stores nothing. The
  only traffic is the tw-tracker page your browser opens, and that tab opens without
  referrer or opener, so tw-tracker gets the link and nothing else.
- **Every market:** it has no settings and no text of its own, so there is nothing to
  translate or configure. World codes and ids are the game's own, on every market and on
  classic, casual and speed worlds alike.

## Development

Node 24, ESM. esbuild is the only dependency.

```bash
npm install
npm run build                              # dist/: the three planners, timetool2, troop overview, tracker link
npm run watch                              # rebuild on change
npm test                                   # unit tests
node test/package-planner/send.smoke.mjs   # headless-Chrome send smoke test (after build)
```

`dist/` is generated; edit `src/` and rebuild. The design and its rationale live in
[`DESIGN-package-planner.md`](DESIGN-package-planner.md).

## timetool2 (not ready)

The repo also holds **timetool2**, a rewrite of an attack-timing aid (countdown bar and
cues on the attack-confirm screen; it never clicks or sends for you). It is work in
progress, not tested on a live page and not submitted to the Script Library. Design:
[`DESIGN.md`](DESIGN.md).

## License

[MIT](LICENSE)
