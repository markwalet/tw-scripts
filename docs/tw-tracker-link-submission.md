# TW Tracker Link: Script Library submission

Submitted 2026-12-18, awaiting review. Code: `dist/tw-tracker-link.js` built from `bf2e2c2`
(`npm run build`), pasted into the form's Script code field.

- Script name: TW Tracker Link
- Category: Other
- Requirements: none
- User data: no

Tested before submitting, on desktop and in the mobile browser version: player, tribe and
village profiles, the map and another screen each opened the right page with
`?utm_source=quickbar`. The test entry loaded the script asynchronously, the way a Library
entry loads its script, and the tab still opened. The desktop network tab showed no
request besides the game's own quickbar-entry fetch and the opened page. The Tribal Wars
app was not checked (not installed).

Description (BBCode, plain • lines):

```
[b]TW Tracker Link[/b]
Takes you straight to the right page: on a player's profile, one click on the quickbar opens that same player on tw-tracker.net in a new tab, with no searching for the world and the name there. It works like the TWStats link the game shows on player and tribe profiles, but also for villages and the map, and from the quickbar on any screen. tw-tracker.net is my own site, with the history and statistics of players, tribes and villages.

[b]What it opens[/b]
• On a player's profile: that player on tw-tracker.net.
• On a tribe's profile: that tribe.
• On a village's info page: that village.
• On the map: the world's map.
• On any other screen: your own player page.

[b]Rules[/b]: it only reads the world, the screen and your player id from the game, and the id in the page's address. It makes no requests at all, to TribalWars or anywhere else: the only traffic is the page your browser opens. No cookies, no storage, no settings and no text of its own, so it works the same on every market and world. The new tab opens without referrer, so tw-tracker.net receives the link and nothing else. Every link ends in ?utm_source=quickbar, so tw-tracker.net can count visits from the quickbar. Source: readable, not minified.
```
