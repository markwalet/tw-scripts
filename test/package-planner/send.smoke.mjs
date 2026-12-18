// Headless smoke test of sending (#6): runs the BUILT planners (dist/package-planner.js;
// dist/am-resource-planner.js and dist/warehouse-balancer.js for their scenarios) in Chrome
// with stubbed TW globals (TribalWars.post records calls and never touches a server) on
// overview fixtures with several targets, then clicks through the popup.
//   npm run build && node test/package-planner/send.smoke.mjs
//   (SMOKE_ONLY=build-nl,build-no-am to run some; SMOKE_SHOTS=<dir> for a screenshot of each)
// Checks: lock ~200 ms, sent card moves to the bottom (list keeps its length), focus moves
// to the next button, Enter acts once per key press (repeats cancelled until released), one request
// per click, the failure path and the fallback. #19: a game error fails only its card (its
// own village-by-village rows, the other cards keep sending); bot protection, an HTTP error
// or no answer stop everything; one-at-a-time = no request while another is pending.
// mobile-sitter: TW mobile + sitting, 360 px wide window, TW-like Dialog stub: no horizontal
// scroll, send buttons on screen and tap-sized, no auto-focus, `&t=` on every own GET.
// Review fixes: TribalWars.post throwing is never re-sent; an open settings input survives re-renders;
// a cached config keeps its time; two runs share 5/s. 2026-12-18 (Script Library review): a
// failed read is never retried by itself, only by its Retry button (config-fails at the
// start, trader-fails during a plan).
// #16 (stubbed game with real per-source stock): precheck = after a successful answer the
// next card whose source the game reports short is trimmed/marked before its send;
// failure-record = a game refusal marks only its card, the rest keep sending; fallback-precheck = the fallback list after a
// failure leaves out a source the game reports short.
// Review fixes 3: game-error-twice = two game errors in a row each fail only their card
// (2026-12-18: no stop for that any more, every send is its own key press); (was: a second one in a
// row stops everything; recalc-pending = Recalculate waits for the pending answer and a
// captcha still stops the next plan; fallback-recheck = open rows are rebuilt after every
// answer, no row while a request is pending; map-send-left = a map_send answer without
// numbers subtracts what was sent, and a failed card sent row by row counts as sent.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clusterFixtures } from './fixtures/clusters.js';
import { academyPage } from './fixtures/academy.js';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
/** One built file per script (2026-12-10: the planner's three modes became three scripts). */
const bundles = Object.fromEntries(['package-planner', 'am-resource-planner', 'warehouse-balancer'].map((f) => [f, readFileSync(new URL(`../../dist/${f}.js`, import.meta.url), 'utf8')]));
const fx = { ...clusterFixtures(4), academy: academyPage(2, 3), ...amFixtures() };

/** Build mode (§10): the Account Manager list (X04 villages, short of iron, Active on "Classic"; 101 paused), one template, the building config. */
function amFixtures() {
  const row = (id, active) => `<tr class="row_a"><td><input class="am_village_edit" type="checkbox" name="villages[]" value="${id}"></td><td>Classic</td><td>0 / 50</td>
    <td>${active ? ` Active ( <a href="/game.php?screen=am_village&amp;action=village_status&amp;village=${id}&amp;status=1&amp;h=x">Pause</a> )` : ` Paused ( <a href="/game.php?screen=am_village&amp;action=village_status&amp;village=${id}&amp;h=x">Continue</a> )`}</td><td></td></tr>`;
  const select = '<select name="template"><option value="12">Resources (System)</option><option value="40">Classic</option></select>';
  const amVillages = `<html><body>${select}<table id="village_table"><tr><th>Village</th></tr>${[104, 204, 304, 404].map((id) => row(id, true)).join('')}${row(101, false)}</table></body></html>`;
  const step = (b, l) => `<tr class="sortable_row" data-building="${b}"><td><span class="level_relative">+1</span> <span class="level_absolute">(Level ${l})</span></td></tr>`;
  const amTemplate = `<html><body><input type="checkbox" name="farm_upgrade_toggle" checked><select name="population_upgrades"><option value="10" selected>10%</option></select>
    <table>${step('main', 25)}${step('market', 20)}${step('farm', 30)}</table></body></html>`;
  return { amVillages, amTemplate, buildinfo: readFileSync(new URL('../fixtures/package-planner/building-info.xml', import.meta.url), 'utf8') };
}

// ---- runs in the page -----------------------------------------------------------------
function stubs(fx, scenario) {
  window.__posts = [];
  window.__gets = [];
  const mobile = scenario.name === 'mobile-sitter';
  localStorage.clear();
  // Each script its own settings key: en1pp_settings, en1pp_build_settings, en1pp_balance_settings.
  const key = scenario.script ? `en1pp_${scenario.script}_settings` : 'en1pp_settings';
  if (scenario.nobles) localStorage.setItem(key, JSON.stringify({ version: 1, nobles: scenario.nobles }));
  if (scenario.settings) localStorage.setItem(key, JSON.stringify({ version: 1, ...scenario.settings }));
  // No mine levels -> no production counted at the targets (no longer a setting): the stock
  // scenarios below are derived from a plan without it.
  if (scenario.noMines) fx.buildings = fx.buildings.replace(/\bb_(wood|stone|iron)\b/g, 'x_$1');
  // Build mode on tribalwars.nl: Dutch labels; the building names come from the game's own
  // Buildings overview headers (here one renamed, to see it is the header that is used).
  if (scenario.market === 'nl') fx.buildings = fx.buildings.replace('data-title="Farm"', 'data-title="Boerderij (header)"');
  // No Account Manager village: every row paused (live: a "Continue" link without status=).
  if (scenario.noAm) fx.amVillages = fx.amVillages.replace(/&amp;status=1/g, '');
  window.game_data = { world: 'en1', market: scenario.market ?? 'en', device: mobile ? 'mobile' : 'desktop', majorVersion: '9', link_base_pure: '/game.php?village=101&screen=',
    player: { id: 1, sitter: mobile ? '7' : '0' }, features: { Premium: { active: true } } };
  window.UI = { SuccessMessage() {}, ErrorMessage() {} };
  if (scenario.name === 'enter-key') {
    // TW's own tooltips: UI.ToolTip takes the titles over (as its jQuery plugin does).
    window.__tips = [];
    window.jQuery = (n) => ({ find: (sel) => [...n.querySelectorAll(sel)] });
    window.UI.ToolTip = (els) => { for (const e of els) { window.__tips.push(e.getAttribute('title')); e.removeAttribute('title'); } };
  }
  if (scenario.name === 'groups') {
    localStorage.setItem('en1pp_settings', JSON.stringify({ version: 1, senderGroup: 5, receiverGroup: 6 }));
    fx.prod = `<div class="vis_item">Groups: <strong class="group-menu-item" data-group-id="0">&gt;all&lt;</strong>
      <a class="group-menu-item" data-group-id="5" href="#">[Senders]</a> <a class="group-menu-item" data-group-id="6" href="#">[Academies]</a></div>${fx.prod}`;
  }
  if (mobile) {
    // Long names must wrap, not widen the popup.
    fx.prod = fx.prod.replaceAll('data-text="Village ', 'data-text="Averyveryverylongvillagenamewithoutanyspaces');
    // Like TW's Dialog: .popup_box gets `mobile` below 500 px; content goes in .popup_box_content.
    window.jQuery = (n) => n;
    window.Dialog = { show(id, el) {
      const box = document.createElement('div');
      box.className = `popup_box${innerWidth < 500 ? ' mobile' : ''}`;
      box.style.cssText = 'position:absolute;left:0;right:0;top:0;padding:8px;background:#f4e4bc';
      const content = document.createElement('div');
      content.className = 'popup_box_content';
      content.appendChild(el);
      box.appendChild(content);
      document.body.appendChild(box);
    } };
  }
  if (scenario.name === 'config-cache') {
    window.__cachedAt = Date.now() - 23 * 3600 * 1000; // cached 23 h ago: still valid, must not be renewed
    localStorage.setItem('en1pp_config', JSON.stringify({ at: window.__cachedAt, xml: fx.config }));
  }
  window.__getTimes = [];
  let configFails = scenario.configFails || 0;
  let traderFails = scenario.traderFails || 0;
  window.fetch = async (url) => {
    window.__gets.push(String(url));
    window.__getTimes.push(performance.now());
    if (url.includes('get_config') && configFails > 0) {
      configFails -= 1;
      return { ok: false, status: 500, text: async () => '' };
    }
    if (url.includes('mode=trader') && traderFails > 0) {
      traderFails -= 1;
      return { ok: false, status: 500, text: async () => '' };
    }
    const text = url.includes('get_config') ? fx.config : url.includes('get_building_info') ? fx.buildinfo
      : url.includes('am_village&mode=queue') ? fx.amTemplate : url.includes('am_village') ? fx.amVillages : url.includes('mode=prod') ? fx.prod : url.includes('mode=buildings') ? fx.buildings : url.includes('screen=snob') ? fx.academy : '';
    return { ok: true, status: 200, text: async () => text };
  };
  // `stock`: like the game, a source's REAL stock (may be below the overview snapshot):
  // `call` fails with the game's message when a source has less, else it answers with
  // transport_info (resources_left + traders_free) for every source of the request.
  const stock = new Map(Object.entries(scenario.stock || {}).map(([id, s]) => [Number(id), { res: [9e5, 9e5, 9e5], merchants: 46, ...s }]));
  const real = (id) => { if (!stock.has(id)) stock.set(id, { res: [9e5, 9e5, 9e5], merchants: 46 }); return stock.get(id); };
  function game(params, data) {
    if (params.ajaxaction === 'map_send') {
      // Fallback: one transport from the posted source; answers without numbers (shape unverified).
      const s = real(+params.village);
      const r = [data.wood, data.stone, data.iron];
      const loads = Math.ceil((r[0] + r[1] + r[2]) / 1000);
      if (r.some((n, i) => n > s.res[i]) || loads > s.merchants) return null;
      s.res = s.res.map((n, i) => n - r[i]);
      s.merchants -= loads;
      return { message: 'Resources sent' };
    }
    if ((scenario.refuse || []).includes(String(params.village))) return null; // the game refuses this card's request
    const req = new Map();
    for (const [k, v] of Object.entries(data)) {
      const m = /^resource\[(\d+)\]\[(\w+)\]$/.exec(k);
      if (!m) continue;
      const r = req.get(+m[1]) || [0, 0, 0];
      r[['wood', 'stone', 'iron'].indexOf(m[2])] = v;
      req.set(+m[1], r);
    }
    const loads = (r) => Math.ceil((r[0] + r[1] + r[2]) / 1000);
    if ([...req].some(([id, r]) => r.some((n, i) => n > real(id).res[i]) || loads(r) > real(id).merchants)) return null;
    return { success: 'The resources were shipped', transport_info: [...req].map(([id, r]) => {
      const s = real(id);
      s.res = s.res.map((n, i) => n - r[i]);
      s.merchants -= loads(r);
      return { village_id: id, resources_left: { wood: s.res[0], stone: s.res[1], iron: s.res[2] }, needed_trader_capacity: loads(r) * 1000, traders_total: '46', traders_free: s.merchants };
    }) };
  }
  window.TribalWars = {
    post(screen, params, data, onSuccess, onError) {
      const n = window.__posts.push({ screen, params, data });
      if (scenario.stock) {
        const answer = game(params, data);
        setTimeout(() => (answer ? onSuccess(answer) : onError('Not enough resources available')), scenario.slowAt === n ? 1000 : 50);
        return;
      }
      if (scenario.throwAt === n) throw new Error('TribalWars.post broke'); // TW changed: throws before sending
      const slow = scenario.slowAt === n;
      const fail = [].concat(scenario.failAt).includes(n) || (slow && scenario.slowKind === 'game');
      if (fail && scenario.kind === 'noAnswer') return; // like HTTP 429/503: no callback at all
      setTimeout(() => {
        if (!fail) onSuccess({ success: 'Resources requested' });
        else if (scenario.kind === 'captcha') onError();
        else if (scenario.kind === 'http') onError({ status: 500 });
        else onError('Not enough merchants');
      }, slow ? 1000 : 50);
    },
  };
}

async function driver(scenario) {
  const out = { checks: [], posts: null };
  const check = (name, ok, detail) => out.checks.push({ name, ok: !!ok, detail });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out waiting'); await sleep(20); } };
  const $$ = (s) => [...document.querySelectorAll(s)];
  const ids = () => $$('.pp-card').map((c) => c.getAttribute('data-village'));
  const sendButtons = () => $$('.pp-card button.pp-send');
  try {
    await until(() => $$('.pp-calc button').length && !$$('.pp-calc button')[0].disabled);
    if (scenario.name === 'enter-key') {
      // The opening screen reads the Production overview once and shows the totals.
      await until(() => /Total in your villages:/.test(document.querySelector('.pp-root')?.textContent ?? ''));
      check('opening screen: total resources before any plan', /Total in your villages: [\d.]+ [\d.]+ [\d.]+/.test(document.querySelector('.pp-root').textContent));
      await until(() => /Production \(estimate\):/.test(document.querySelector('.pp-root')?.textContent ?? ''));
      check('opening screen: estimated production per hour', /Production \(estimate\): [\d.]+ [\d.]+ [\d.]+ ?per hour/.test(document.querySelector('.pp-root').textContent), document.querySelector('.pp-root').textContent);
    }
    if (scenario.name === 'config-cache') {
      check('valid cached config used, not fetched', !window.__gets.some((u) => u.includes('get_config')), window.__gets);
      const at = JSON.parse(localStorage.getItem('en1pp_config') || '{}').at;
      check('cache time not renewed from a cache read (TTL still expires)', at === window.__cachedAt, { at, was: window.__cachedAt });
      throw 'done';
    }
    if (scenario.configFails) {
      await until(() => $$('.pp-error').length);
      const configGets = () => window.__gets.filter((u) => u.includes('get_config')).length;
      check('config read failed: the error shows with a Retry button', $$('.pp-error button.pp-retry').length === 1 && /reading your villages/.test($$('.pp-error')[0].textContent));
      await sleep(1500);
      check('nothing read again by itself', configGets() === 1, window.__gets);
      $$('button.pp-retry')[0].click();
      await until(() => !$$('.pp-error').length && /Total in your villages:/.test(document.querySelector('.pp-root')?.textContent ?? ''));
      check('Retry: one more read, then the opening screen', configGets() === 2, window.__gets);
      $$('.pp-calc button')[0].click();
      await until(() => $$('.pp-card').length);
      check('and the plan works', $$('.pp-card').length >= 3 && configGets() === 2, window.__gets);
      throw 'done';
    }
    if (scenario.traderFails) {
      $$('.pp-calc button')[0].click();
      await until(() => $$('.pp-error').length);
      const traderGets = () => window.__gets.filter((u) => u.includes('mode=trader')).length;
      check('a read during the plan failed: error with Retry, no cards', $$('button.pp-retry').length === 1 && !$$('.pp-card').length);
      await sleep(1500);
      check('the failed read is not repeated by itself', traderGets() === 1, window.__gets.filter((u) => u.includes('mode=trader')));
      $$('button.pp-retry')[0].click();
      await until(() => $$('.pp-card').length);
      check('Retry plans again (one more read of each overview)', traderGets() === 2 && $$('.pp-card').length >= 3, window.__gets.length);
      throw 'done';
    }
    if (scenario.twice) {
      await until(() => $$('.pp-calc-packages').length === 2);
      $$('.pp-calc-packages').forEach((b) => b.click());
      await until(() => $$('.pp-cards').length === 2);
      const times = [...window.__getTimes].sort((a, b) => a - b);
      const gaps = times.slice(1).map((x, i) => x - times[i]);
      check('script run twice: still ≤ 5 requests/s (one queue for both runs)', gaps.length >= 6 && gaps.every((g) => g >= 190), gaps.map(Math.round));
      throw 'done';
    }
    check('one plan button, the script\'s own', $$('.pp-calc button').length === 1 && $$(`.pp-calc-${scenario.script ?? 'packages'}`).length === 1, $$('.pp-calc button').map((b) => b.className));
    // The settings start folded (2026-12-10): open them where a check reads the form.
    if (['enter-key', 'settings-focus', 'groups', 'build-mode', 'balance-mode'].includes(scenario.name)) {
      check('settings folded at first, the bar shows them in one line', $$('.pp-form')[0].offsetParent === null && /max \d+:\d\d|no travel limit/.test($$('.pp-sethead')[0].textContent), $$('.pp-sethead')[0].textContent);
      $$('.pp-sethead')[0].click();
    }
    if (!scenario.script && scenario.name === 'enter-key') {
      const labels = $$('.pp-form .pp-l').map((l) => l.textContent);
      check('desktop: settings open without a click, the planner\'s rows only', labels.join('|') === 'Max travel time|Villages|Nobles to plan for|Reserve resources|Reserve merchants', labels);
      const [plan, home] = $$('.pp-form .pp-col');
      check('two columns: what to plan left, what stays home right', plan.getBoundingClientRect().right <= home.getBoundingClientRect().left && /Reserve/.test(home.textContent) && /Nobles/.test(plan.textContent));
      check('settings explained in TW\'s own tooltips ("Header :: text"), each handed over once', window.__tips.filter((x) => / :: /.test(x)).length === 5
        && window.__tips.includes('Reserve merchants :: Merchants that stay home in every village that sends'), window.__tips.filter((x) => / :: /.test(x)));
      // The settings are not rebuilt by a render: their titles were handed over once (above).
      const head = $$('.pp-sethead')[0];
      head.click();
      check('the settings bar folds the form; folded it shows the settings in one line, remembered', $$('.pp-form')[0].offsetParent === null
        && head.textContent.includes('max 0:15 · All → All · reserve 0/0/0 · 0 merchants') && JSON.parse(localStorage.getItem('en1pp_settings')).formOpen === false, head.textContent);
      head.click();
      check('and unfolds it again (remembered)', $$('.pp-form')[0].offsetParent !== null && JSON.parse(localStorage.getItem('en1pp_settings')).formOpen === true);
      check('the default travel time is the placeholder (0:15), the field empty', $$('.pp-form input')[0].placeholder === '0:15' && $$('.pp-form input')[0].value === '');
      const form = $$('.pp-form')[0].getBoundingClientRect();
      check('settings: nothing wider than the form', $$('.pp-form *').every((e) => e.getBoundingClientRect().right <= form.right + 0.5), $$('.pp-form *').filter((e) => e.getBoundingClientRect().right > form.right + 0.5).map((e) => e.tagName));
    }
    $$('.pp-calc button')[0].click();
    await until(() => $$(scenario.nobles || scenario.noAm ? '.pp-summary' : '.pp-card').length);
    if (scenario.name === 'enter-key') {
      check('desktop: the Enter hint above the cards, one press per card', $$('.pp-hint')[0]?.textContent === 'Tip: press Enter to send the next card.', $$('.pp-hint')[0]?.textContent);
      // One scrollbar (the game's popup), and never wider than the room it leaves.
      check('the card list has no scrollbar of its own', getComputedStyle($$('.pp-cards')[0]).overflowY === 'visible');
      check('the content is never wider than its container', getComputedStyle($$('.pp-root')[0]).maxWidth === '100%');
      const cached = JSON.parse(localStorage.getItem('en1pp_config') || 'null');
      check('fetched config cached', cached && typeof cached.xml === 'string' && Math.abs(Date.now() - cached.at) < 60000, cached && cached.at);
    }
    if (scenario.throwAt) {
      await sleep(300);
      sendButtons()[0].click();
      await sleep(1000); // a second attempt would come >= 200 ms later
      check('TribalWars.post throwing: tried once, never re-sent', window.__posts.length === 1, window.__posts.length);
      const err = $$('.pp-error').map((e) => e.textContent).join(' ');
      check('TribalWars.post throwing: failure shown, nothing more to send', err.length > 0 && sendButtons().length === 0, err);
      throw 'done';
    }
    if (scenario.name === 'game-error-twice') {
      await sleep(300);
      sendButtons()[0].click(); // #1 ok
      await sleep(300);
      sendButtons()[0].click(); // #2: game error
      await sleep(300);
      check('after one game error the other cards stay usable', sendButtons().length > 0 && !$$('.pp-root > div > .pp-error').length, sendButtons().length);
      sendButtons()[0].click(); // #3, a deliberate click: game error again
      await sleep(300);
      // 2026-12-18: no stop after two in a row any more (each send is its own key press or click).
      check('a second game error in a row fails only its card too', sendButtons().length > 0 && !$$('.pp-root > div > .pp-error').length
        && $$('button.pp-fallback').length === 2, { left: sendButtons().length, fallbacks: $$('button.pp-fallback').length });
      sendButtons()[0].click(); // #4 ok
      await sleep(300);
      check('the next click sends', window.__posts.length === 4, window.__posts.length);
      throw 'done';
    }
    if (scenario.name === 'recalc-pending') {
      await sleep(300);
      sendButtons()[0].click(); // answered after 1 s with the captcha
      await sleep(300);
      const calc = () => $$('.pp-calc button')[0];
      check('Recalculate disabled while a request is pending', calc().disabled);
      calc().click();
      await sleep(900);
      check('the captcha stops all sending', sendButtons().length === 0 && /captcha/.test($$('.pp-error').map((e) => e.textContent).join(' ')));
      check('Recalculate enabled once the answer arrived', !calc().disabled);
      calc().click();
      await until(() => $$('.pp-card').length && !calc().disabled);
      await sleep(300);
      check('a new plan still does not send after the captcha', sendButtons().length === 0 && /captcha/.test($$('.pp-error').map((e) => e.textContent).join(' ')), sendButtons().length);
      check('one request in all', window.__posts.length === 1, window.__posts.length);
      throw 'done';
    }
    if (scenario.slowAt && !scenario.stock) {
      const before = ids();
      await sleep(300);
      sendButtons()[0].click(); // #1: answered after 1 s
      await sleep(300); // the ~200 ms lock is over, the answer is not
      check('buttons stay locked while a request is pending', sendButtons().length === before.length - 1 && sendButtons().every((b) => b.disabled), sendButtons().map((b) => b.disabled));
      sendButtons().forEach((b) => b.click());
      document.activeElement?.click?.(); // another click
      check('no request posted while another is pending', window.__posts.length === 1, window.__posts.length);
      await sleep(900);
      check('next button unlocks once the answer arrived, and takes focus', sendButtons().every((b) => !b.disabled)
        && document.activeElement === sendButtons()[0] && sendButtons()[0].closest('.pp-card').getAttribute('data-village') === before[1]);
      document.activeElement.click();
      check('then one click is one request', window.__posts.length === 2 && String(window.__posts[1].params.village) === before[1], window.__posts.length);
      throw 'done';
    }
    if (scenario.name === 'settings-focus') {
      const input = $$('.pp-form input')[0];
      input.focus();
      input.value = '1:3'; // typing, not committed (no change event yet)
      await sleep(300);
      sendButtons()[0].click(); // re-renders the popup: on click, on the answer, after the lock
      await sleep(400);
      check('re-render keeps the settings input, its focus and the typed text', input.isConnected && document.activeElement === input && input.value === '1:3',
        { connected: input.isConnected, active: document.activeElement?.tagName, value: input.value });
      throw 'done';
    }
    if (scenario.nobles) {
      // Academy fixture: price 2, stored 3 -> 2 nobles = 2 + 3 = 5 packages, 2 still missing.
      const text = $$('.pp-summary')[0]?.textContent || '';
      check('noble target line in the summary', text.includes('2 nobles = 5 packages, 2 still missing'), text);
      check('plan capped at the missing packages', text.includes('2 packages storable') && text.includes('(5 stored in total)'), text);
      check('one academy page read', window.__gets.filter((u) => u.includes('screen=snob')).length === 1, window.__gets);
      throw 'done';
    }
    if (scenario.name === 'mobile-sitter') {
      const doc = document.documentElement;
      check('no horizontal scroll at 360 px', innerWidth <= 400 && doc.scrollWidth <= innerWidth 
        && $$('.pp-root, .pp-root *').every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5 && e.scrollWidth <= e.clientWidth + 1),
        { innerWidth, scrollWidth: doc.scrollWidth, wide: $$('.pp-root, .pp-root *').filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className) });
      const rects = sendButtons().map((b) => b.getBoundingClientRect());
      check('send buttons on screen and tap-sized', rects.length >= 3 && rects.every((r) => r.left >= 0 && r.right <= innerWidth && r.height >= 36), rects.map((r) => [r.left, r.right, r.height]));
      check('no auto-focus on mobile (tap only)', !document.activeElement?.classList.contains('pp-send'));
      check('mobile: no Enter hint', !$$('.pp-hint').length);
      const [plan, home] = $$('.pp-form .pp-col');
      check('mobile: one column (what stays home under what to plan)', home.getBoundingClientRect().top >= plan.getBoundingClientRect().bottom);
      await sleep(300);
      sendButtons()[0].click();
      check('a tap sends one request', window.__posts.length === 1, window.__posts.length);
      await sleep(250);
      check('&t=<player id> on every own GET while sitting', window.__gets.length >= 3 && window.__gets.every((u) => /[?&]t=1(&|$)/.test(u)), window.__gets);
      check('no academy page read without a noble target', !window.__gets.some((u) => u.includes('screen=snob')), window.__gets);
      const links = $$('a[href*="game.php"]').map((a) => a.getAttribute('href'));
      check('game links (Academy › Store) carry &t=', links.length >= 1 && links.every((u) => /[?&]t=1(&|$)/.test(u)), links);
      throw 'done';
    }
    if (scenario.name === 'build-mode') {
      // Same popup as the noble planner: one scrollbar (the game's), never wider than its room.
      check('build: the card list has no scrollbar of its own', getComputedStyle($$('.pp-cards')[0]).overflowY === 'visible');
      check('build: the content is never wider than its container', getComputedStyle($$('.pp-root')[0]).maxWidth === '100%');
      const am = window.__gets.filter((u) => u.includes('am_village'));
      check('reads the AM list (all, one page) and the one template in use, once', am.length === 2 && /am_village&group=0&page=-1/.test(am[0]) && /mode=queue&template=40/.test(am[1]), am);
      check('reads the building config', window.__gets.some((u) => u.includes('get_building_info')), window.__gets);
      const summary = $$('.pp-summary')[0]?.textContent ?? '';
      check('summary shows the total resources in the villages', /Total in your villages: [\d.]+ [\d.]+ [\d.]+/.test(summary), summary);
      check('summary shows the estimated production', /Production \(estimate\): [\d.]+ [\d.]+ [\d.]+ ?per hour/.test(summary), summary);
      check('summary counts the Account Manager villages at the target', /of 4 Account Manager villages ha(ve|s) 1:00 of building/.test(summary), summary);
      check('cards only for active AM villages', ids().length >= 1 && ids().every((id) => /^[1-4]04$/.test(id)), ids());
      const card = $$('.pp-card')[0];
      check('card: covered time before → after, and the steps it pays for', /Building covered: 0:00 → \d+:\d\d/.test(card.textContent) && card.textContent.includes('pays for Farm 22'), card.textContent);
      const first = $$('.pp-form .pp-l')[0];
      check('settings: the building time comes first, 1:00 by default', first.textContent === 'Building time per village' && $$('.pp-form input')[0].value === '1:00', first.textContent);
      sendButtons()[0].click();
      await sleep(300);
      check('one Request per card, as in package mode', window.__posts.length === 1 && window.__posts[0].params.ajaxaction === 'call' && String(window.__posts[0].params.village) === ids().at(-1), window.__posts.map((p) => p.params));
      const labels = $$('.pp-form .pp-l').map((l) => l.textContent);
      check('settings: no noble target', !labels.some((l) => /noble/i.test(l)), labels);
      check('its own settings key, the planner\'s untouched', !!localStorage.getItem('en1pp_build_settings') && !localStorage.getItem('en1pp_settings'), Object.keys(localStorage));
      throw 'done';
    }
    if (scenario.name === 'build-nl') {
      const summary = $$('.pp-summary')[0]?.textContent ?? '';
      check('nl: the script speaks Dutch', $$('.pp-calc button')[0].textContent === 'Bouwen plannen' && /van 4 accountmanagerdorpen/.test(summary), summary);
      const card = $$('.pp-card')[0];
      check('nl: card in Dutch, steps named as the game names them', /Bouwtijd gedekt: 0:00 → \d+:\d\d/.test(card.textContent) && card.textContent.includes('betaalt Boerderij (header) 22'), card.textContent);
      check('nl: the send button in Dutch', /Aanvragen/.test(sendButtons()[0].textContent), sendButtons()[0].textContent);
      throw 'done';
    }
    if (scenario.name === 'build-no-am') {
      const summary = $$('.pp-summary')[0]?.textContent ?? '';
      check('no Account Manager village: says so, no "0 of 0" and no cards', /No village to plan for: the Account Manager develops none/.test(summary) && !/0 of 0/.test(summary) && !$$('.pp-card').length, summary);
      check('reads no template page', window.__gets.filter((u) => u.includes('mode=queue')).length === 0, window.__gets);
      throw 'done';
    }
    if (scenario.name === 'balance-mode') {
      check('reads no Account Manager page and no building config', !window.__gets.some((u) => u.includes('am_village') || u.includes('get_building_info')), window.__gets);
      const summary = $$('.pp-summary')[0]?.textContent ?? '';
      check('summary counts the villages that fill up before the next run, and how many no longer do', /8 villages fill up within 2:00: 8 no longer do after everything arrives/.test(summary), summary);
      check('summary: when every village is full, per resource', /Every village full in: \d+:\d\d \d+:\d\d \d+:\d\d/.test(summary), summary);
      check('summary shows total resources and production', /Total in your villages: [\d.]+ [\d.]+ [\d.]+/.test(summary) && /Production \(estimate\)/.test(summary), summary);
      const card = $$('.pp-card')[0];
      check('card: when the receiver is full after arrival', /(Full in \d+:\d\d|Never full) after arrival/.test(card.textContent), card.textContent);
      const first = $$('.pp-form .pp-l')[0];
      check('settings: the next run comes first (as set: 2:00)', first.textContent === 'Next run in' && $$('.pp-form input')[0].value === '2:00', first.textContent);
      sendButtons()[0].click();
      await sleep(300);
      check('one Request per card, as in the other modes', window.__posts.length === 1 && window.__posts[0].params.ajaxaction === 'call' && String(window.__posts[0].params.village) === ids().at(-1), window.__posts.map((p) => p.params));
      check('its own settings key', !!localStorage.getItem('en1pp_balance_settings') && !localStorage.getItem('en1pp_settings'), Object.keys(localStorage));
      throw 'done';
    }
    if (scenario.name === 'groups') {
      const all = window.__gets.filter((u) => u.includes('overview_villages'));
      const group = (u) => /[?&]group=(\d+)/.exec(u)?.[1];
      check('the opening totals read is the Production overview of all villages', all[0].includes('mode=prod') && group(all[0]) === '0', all);
      check('a plan clicked during the opening read skips its Buildings read (production)', !all[1].includes('mode=buildings'), all);
      const gets = all.slice(1); // Calculate's reads
      check('group members read first (sender, then receiver group)', group(gets[0]) === '5' && group(gets[1]) === '6' && gets[0].includes('mode=prod'), gets);
      check('every later overview read is group 0 (TW left on "all")', gets.length >= 5 && gets.slice(2).every((u) => group(u) === '0'), gets);
      check('cards with groups set', ids().length >= 3, ids());
      const opts = $$('.pp-form select').filter((s) => s.options[0].text === 'All').map((s) => [...s.options].map((o) => o.text).join('|') + '=' + s.value);
      check('group dropdowns: All + the groups from the overview, stored choice selected', opts.join() === 'All|Senders|Academies=5,All|Senders|Academies=6', opts);
      throw 'done';
    }
    if (scenario.stock) {
      // Plan of the 4-cluster fixture, card order 103 303 405 105 205 203 403; source 301
      // ships 13,000 iron into 303, 10,813 into 205 and 110 into 203; source 201 ships 5,813
      // into 105 and 19,000 into 203.
      const sendAll = async (n) => { for (let i = 0; i < n; i += 1) { await sleep(300); sendButtons()[0].click(); } await sleep(300); };
      const card = (id) => $$(`.pp-card[data-village="${id}"]`)[0];
      const payload = (to) => window.__posts.find((p) => String(p.params.village) === to)?.data;
      check('card order of the fixture plan', ids().join() === '103,303,405,105,205,203,403', ids());
      const rowOf = (key) => $$(`.pp-row[data-key="${key}"]`)[0];
      if (scenario.name === 'fallback-recheck') {
        await sendAll(4); // 103 303 405 ok; 105 refused by the game
        $$('.pp-card[data-village="105"] button.pp-fallback')[0].click();
        await sleep(50);
        check('rows of 105 built (201 not reported yet: as planned)', /5\.813/.test(rowOf('201-105')?.textContent || ''), rowOf('201-105')?.textContent);
        sendButtons()[0].click(); // 205: answered after 1 s
        await sleep(300);
        rowOf('201-105').querySelector('button').click();
        check('no row is sent while a card request is pending', window.__posts.length === 5, window.__posts.length);
        await sleep(900);
        sendButtons()[0].click(); // 203: the game now reports 201 has 4,813 iron left
        await sleep(300);
        check('open fallback rows rechecked after a later answer: short source trimmed', /4 merchants/.test(rowOf('201-105')?.textContent || ''), rowOf('201-105')?.textContent);
        rowOf('201-105').querySelector('button').click();
        await sleep(300);
        const q = window.__posts[6];
        check('trimmed row sends what the game reports', q?.params.ajaxaction === 'map_send' && String(q.params.village) === '201' && q.data.iron === 4000, q);
        throw 'done';
      }
      if (scenario.name === 'map-send-left') {
        await sendAll(5); // 103 303 405 105 ok (301: 10,863 iron left); 205 refused by the game
        $$('.pp-card[data-village="205"] button.pp-fallback')[0].click();
        await sleep(50);
        for (const key of ['301-205', '204-205']) { rowOf(key).querySelector('button').click(); await sleep(300); }
        check('both rows sent via map_send', window.__posts.slice(5).every((p) => p.params.ajaxaction === 'map_send') && window.__posts.length === 7
          && $$('.pp-row').every((r) => r.textContent.includes('✓ Sent')), window.__posts.length);
        check('a map_send answer without numbers: the source\'s sent amounts are subtracted, the next card using it is reduced',
          /reduced/i.test(card('203').textContent), card('203').textContent);
        await sendAll(2); // 203, 403
        check('the reduced card leaves out the source that has nothing left', !('resource[301][iron]' in (payload('203') || {})) && card('203').textContent.includes('✓ Sent'), payload('203'));
        const line = $$('.pp-summary span').map((e) => e.textContent).find((x) => / of \d+ sent/.test(x)) || '';
        check('a failed card fully sent village by village counts as sent', /7 of 7 sent/.test(line), line);
        throw 'done';
      }
      if (scenario.name === 'fallback-precheck') {
        await sendAll(6); // 103 303 405 105 205 ok (201: 500 iron left); 203 fails: 202 has 500 iron
        $$('.pp-card[data-village="203"] button.pp-fallback')[0].click();
        await sleep(50);
        const into = (id) => $$(`.pp-row[data-to="${id}"]`).length;
        check('fallback: the failed target only, source the game reports short left out', into(203) === 2 && $$('.pp-row').length === 2, { 203: into(203), all: $$('.pp-row').length });
        check('the card after the failed one still has its Request button', !!card('403').querySelector('button.pp-send'), card('403').textContent);
        throw 'done';
      }
      if (scenario.name === 'precheck') {
        await sendAll(3); // 103, 303, 405: the game now reports 301 has 5,300 iron left
        const reduced = $$('.pp-card').filter((c) => /reduced/i.test(c.textContent)).map((c) => c.getAttribute('data-village'));
        check('before the next send, the card whose source the game reports short says so', reduced.join() === '205', reduced);
        check('reduced card names the packages that may be short', /1 package may be short/.test(card('205').textContent), card('205').textContent);
        await sendAll(2); // 105, 205: 201 now has 500 iron left, 301 has 300
        check('next short card marked before its send', /reduced/i.test(card('203').textContent) && !/reduced/i.test(card('403').textContent), [card('203').textContent, card('403').textContent]);
        await sendAll(2); // 203, 403
        check('one request per click, no failure', window.__posts.length === 7 && !$$('.pp-error').length, { posts: window.__posts.length, err: $$('.pp-error').map((e) => e.textContent) });
        const p205 = payload('205');
        check('short source trimmed to what it has, whole merchant loads', p205['resource[301][iron]'] === 5000 && p205['resource[204][wood]'] === 3894, p205);
        check('source with what is planned is not trimmed (110 iron of 300 left)', payload('203')['resource[301][iron]'] === 110, payload('203'));
        const p203 = payload('203');
        check('source left with less than one load drops out of the card', !('resource[201][iron]' in p203) && p203['resource[202][iron]'] === 1000, p203);
        check('all cards sent', $$('.pp-card').every((c) => c.textContent.includes('✓ Sent')), ids());
      } else {
        await sendAll(5); // 103, 303, 405, 105 ok; 205: source 204 really has 1,000 wood (overview: 30,879)
        const err = $$('.pp-error').map((e) => e.textContent).join(' ');
        check('the game\'s failure is shown', err.includes('Not enough resources available'), err);
        check('failed card marked, with the game\'s message', /✗ Failed/.test(card('205').textContent) && card('205').textContent.includes('Not enough resources available'), card('205').textContent);
        await sendAll(2); // #19: the cards after the failed one still send
        const posted = window.__posts.map((p) => String(p.params.village));
        check('cards after the failed one still send', posted.join() === '103,303,405,105,205,203,403'
          && ['203', '403'].every((id) => card(id).textContent.includes('✓ Sent')), posted);
      }
      throw 'done';
    }
    const before = ids();
    check('several cards', before.length >= 3, before);
    check('focus on the first send button after Calculate', document.activeElement === sendButtons()[0]);
    await sleep(300); // the request queue spaces requests >= 200 ms after the overview reads

    sendButtons()[0].click();
    sendButtons()[0]?.click(); // second click inside the lock
    const after = ids();
    check('one request per click, none during the lock', window.__posts.length === 1, window.__posts.length);
    const p = window.__posts[0];
    const keys = Object.keys(p.data);
    check('Request resources into the clicked target', p.screen === 'market' && p.params.ajaxaction === 'call' && String(p.params.village) === before[0], p.params);
    check('payload: target_id 0 + resource[src][wood|stone|iron]', p.data.target_id === 0 && keys.length > 1 && keys.slice(1).every((k) => /^resource\[\d+\]\[(wood|stone|iron)\]$/.test(k)), p.data);
    check('list keeps its length', after.length === before.length, after);
    check('sent card moved to the bottom', after[after.length - 1] === before[0] && after[0] === before[1], after);
    const last = $$('.pp-card').pop();
    check('clicked card greyed, sending (not yet answered)', last.classList.contains('pp-done') && last.textContent.includes('Sending'), last.textContent);
    check('all send buttons locked', sendButtons().every((b) => b.disabled));
    await sleep(250);
    const answered = $$('.pp-card').pop();
    check('answered card shows ✓ Sent', answered.textContent.includes('✓ Sent'), answered.textContent);
    check('unlocked after ~200 ms', sendButtons().every((b) => !b.disabled));
    check('focus moved to the next card', document.activeElement === sendButtons()[0] && document.activeElement.closest('.pp-card').getAttribute('data-village') === before[1]);

    if (scenario.name === 'enter-key') {
      // One key press = one action: the popup cancels Enter's key repeats (a held key) and any
      // Enter before the last one was released; a new press goes through to the button.
      const key = (type, repeat = false) => {
        const e = new KeyboardEvent(type, { key: 'Enter', repeat, bubbles: true, cancelable: true });
        (document.activeElement || document.body).dispatchEvent(e);
        return e.defaultPrevented;
      };
      key('keyup');
      check('Enter: a new press goes through', key('keydown') === false);
      check('Enter held: its key repeats are cancelled', key('keydown', true) === true && key('keydown', true) === true);
      check('Enter not released (no repeat flag): cancelled too', key('keydown') === true);
      key('keyup');
      check('released, then pressed again: goes through', key('keydown') === false);
      key('keyup');
      // Rapid clicks on the focused button ~30/s for 1 s: the lock still allows ≤ 1 request per 200 ms.
      for (let t = 0; t < 1000; t += 33) { document.activeElement?.click?.(); await sleep(33); }
      await sleep(300);
      const posts = window.__posts.map((x) => String(x.params.village));
      check('rapid clicks walk down the list, ≤ 1 request per 200 ms', posts.length >= 4 && posts.length <= 7, posts);
      check('each target requested once, in list order', new Set(posts).size === posts.length && posts.every((v, i) => v === before[i]), { posts, before });
    }

    if (scenario.failAt) {
      sendButtons()[0].click(); // request #2 fails
      await sleep(scenario.kind === 'noAnswer' ? 10500 : 300);
      const n = window.__posts.length;
      const err = $$('.pp-error').map((e) => e.textContent).join(' ');
      check(`failure shown (${scenario.kind})`, scenario.kind === 'game' ? err.includes('Not enough merchants') : err.length > 0, err);
      if (scenario.kind === 'game') {
        // #19: only the failed card stops; it offers its own village-by-village rows.
        const failed = $$(`.pp-card[data-village="${before[1]}"]`)[0];
        check('failed card shows ✗ Failed and the game\'s message', failed.textContent.includes('✗ Failed') && failed.textContent.includes('Not enough merchants'), failed.textContent);
        check('other cards stay usable', sendButtons().length === before.length - 2 && sendButtons().every((b) => !b.disabled), sendButtons().length);
        check('focus moves on after a game error', !!document.activeElement?.classList.contains('pp-send'), document.activeElement?.outerHTML);
        document.activeElement?.click?.(); // the next Enter press: the next card sends
        await sleep(300);
        check('the next press sends the next card', window.__posts.length === n + 1 && String(window.__posts[n].params.village) === before[2]
          && $$(`.pp-card[data-village="${before[2]}"]`)[0].textContent.includes('✓ Sent'), window.__posts.map((p) => p.params.village));
        const fb = $$('button.pp-fallback');
        check('fallback offered on the failed card only', fb.length === 1 && fb[0].closest('.pp-card').getAttribute('data-village') === before[1], fb.length);
        fb[0].click();
        await until(() => $$('.pp-row').length);
        const tos = new Set($$('.pp-row').map((r) => r.getAttribute('data-to')));
        check('fallback rows: only the failed target', tos.size === 1 && tos.has(before[1]), [...tos]);
        $$('.pp-row button.pp-send')[0].click();
        const q = window.__posts[n + 1];
        check('fallback: one transport per click via map_send from the source', window.__posts.length === n + 2 && q.params.ajaxaction === 'map_send'
          && Number.isFinite(+q.params.village) && Object.keys(q.data).join() === 'target_id,wood,stone,iron', q);
      } else {
        check('everything stops: remaining cards greyed out, buttons disabled', sendButtons().length === 0 && $$('.pp-card:not(.pp-done)').length === 0, ids());
        $$('.pp-card button').forEach((b) => b.click());
        check('no further requests after a failure', window.__posts.length === n && n === 2, n);
        check('no fallback offered', $$('button.pp-fallback').length === 0);
      }
    }
  } catch (e) {
    if (e !== 'done') check('no exception', false, String(e && e.stack || e));
  }
  out.posts = window.__posts.length;
  const pre = document.createElement('pre');
  pre.id = 'smoke-result';
  pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out))));
  parent.document.body.appendChild(pre); // parent === window outside the iframe
}

// ---- runner -----------------------------------------------------------------------------
const scenarios = [
  { name: 'enter-key' },
  { name: 'game-error', failAt: 2, kind: 'game' },
  { name: 'captcha', failAt: 2, kind: 'captcha' },
  { name: 'http-error', failAt: 2, kind: 'http' },
  { name: 'no-answer', failAt: 2, kind: 'noAnswer' },
  { name: 'mobile-sitter' },
  { name: 'groups' },
  { name: 'noble-target', nobles: 2 },
  { name: 'post-throws', throwAt: 1 },
  { name: 'one-at-a-time', slowAt: 1, slowKind: 'ok' },
  { name: 'settings-focus' },
  { name: 'config-cache' },
  { name: 'config-fails', configFails: 1 },
  { name: 'trader-fails', traderFails: 1 },
  { name: 'run-twice', twice: true },
  { name: 'build-mode', script: 'build' },
  { name: 'build-nl', script: 'build', market: 'nl' },
  { name: 'build-no-am', script: 'build', noAm: true },
  // Balance (§11): next run in 2:00, 8 cluster villages fill up before it.
  { name: 'balance-mode', script: 'balance', settings: { targetSeconds: 7200 } },
  // #16: the real stock of 301 and 201 is below the overview (18,300 and 6,313 iron, not
  // 50,294 and 109,823). These stock scenarios are derived from one plan, so they plan
  // without the targets' production (#18; no mine levels since it stopped being a setting)
  // and without a travel limit (the planner's 0:15 default came later): the send checks
  // don't move with the solver.
  { name: 'precheck', noMines: true, settings: { maxTravelSeconds: 360000 }, stock: { 301: { res: [9e5, 9e5, 18300] }, 201: { res: [9e5, 9e5, 6313] } } },
  // Fallback after a failure: 201's 500 iron left (reported) drops its row into 203.
  { name: 'fallback-precheck', noMines: true, settings: { maxTravelSeconds: 360000 }, stock: { 201: { res: [9e5, 9e5, 6313] }, 202: { res: [9e5, 9e5, 500] } } },
  // #16: 204 really has 1,000 wood (overview 30,879): card 205 fails, evidence kept.
  // Review fixes #3 (popup): two game errors in a row stop everything; Recalculate waits
  // for the pending answer and a stop holds for the next plan too.
  { name: 'game-error-twice', failAt: [2, 3], kind: 'game' },
  { name: 'recalc-pending', slowAt: 1, slowKind: 'game', kind: 'captcha' },
  // Open fallback rows are rechecked on every answer; one request at a time holds for rows.
  { name: 'fallback-recheck', noMines: true, settings: { maxTravelSeconds: 360000 }, refuse: ['105'], slowAt: 5, stock: { 201: { res: [9e5, 9e5, 23813] } } },
  // map_send answers carry no numbers: the sent amounts come off the source's last known numbers.
  { name: 'map-send-left', noMines: true, settings: { maxTravelSeconds: 360000 }, refuse: ['205'], stock: { 301: { res: [9e5, 9e5, 23863] } } },
  { name: 'failure-record', noMines: true, settings: { maxTravelSeconds: 360000 }, stock: { 204: { res: [1000, 9e5, 9e5] } } },
];
const dir = mkdtempSync(join(tmpdir(), 'pp-smoke-'));
let failed = 0;
try {
  // SMOKE_ONLY=build-nl,… runs only those; SMOKE_SHOTS=<dir> also saves a screenshot of each.
  const only = process.env.SMOKE_ONLY?.split(',');
  for (const s of scenarios.filter((x) => !only || only.includes(x.name))) {
    const bundle = bundles[{ build: 'am-resource-planner', balance: 'warehouse-balancer' }[s.script] ?? 'package-planner'];
    const run = `<script>${bundle.replace(/<\/script/gi, '<\\/script')}</script>`;
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<script>(${stubs})(${JSON.stringify(fx).replace(/</g, '\\u003c')}, ${JSON.stringify(s)});</script>
${s.twice ? run + run : run}
<script>(${driver})(${JSON.stringify(s)});</script></body></html>`;
    const file = join(dir, `${s.name}.html`);
    // Headless Chrome won't shrink its window below 500 px: run the narrow case in a 360 px iframe.
    const narrow = (/** @type {string} */ x) => `<!doctype html><body style="margin:0"><iframe style="width:360px;height:740px;border:0" srcdoc="${x.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe></body>`;
    writeFileSync(file, s.name === 'mobile-sitter' ? narrow(html) : html);
    const dom = execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${join(dir, 'profile')}`,
      '--virtual-time-budget=30000', '--dump-dom', `file://${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 });
    if (process.env.SMOKE_SHOTS) {
      execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${join(dir, 'profile')}`, '--hide-scrollbars',
        '--virtual-time-budget=30000', '--window-size=760,1100', `--screenshot=${join(process.env.SMOKE_SHOTS, `${s.name}.png`)}`, `file://${file}`], { stdio: 'ignore', timeout: 120000 });
    }
    const m = dom.match(/<pre id="smoke-result">([^<]*)<\/pre>/);
    if (!m) { console.log(`✗ ${s.name}: no result (driver did not finish)`); failed += 1; continue; }
    const out = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
    for (const c of out.checks) {
      console.log(`${c.ok ? '✓' : '✗'} ${s.name}: ${c.name}${c.ok ? '' : `  ${JSON.stringify(c.detail)}`}`);
      if (!c.ok) failed += 1;
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
