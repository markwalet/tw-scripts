// The popup on a tiny fake DOM (just what shared/dom.js and the popup use): grouping,
// villages under a group, and that each recall click sends ONE request with exactly the
// stacks that button covers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.style = {}; this.listeners = {}; this.className = ''; this._text = null; }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text ?? this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(evt, fn) { (this.listeners[evt] ??= []).push(fn); }
  appendChild(c) { this._text = null; this.children.push(c); return c; }
  replaceChildren(...cs) { this._text = null; this.children = cs.map((c) => (typeof c === 'string' ? c : c)); }
}
const head = new El('head');
globalThis.document = {
  createElement: (tag) => new El(tag),
  createTextNode: (s) => s,
  getElementById: () => null,
  head,
};

const { createPopup } = await import('../../src/troop-overview/ui/popup.js');
const { makeTranslator } = await import('../../src/troop-overview/core/i18n.js');
const { parseSupport, parseCombined } = await import('../../src/troop-overview/core/parse-units.js');
const { summary } = await import('../../src/troop-overview/core/troops.js');

const fixture = (f) => readFileSync(new URL(`../fixtures/troop-overview/${f}`, import.meta.url), 'utf8');
const all = (el, pred, out = []) => { for (const c of el.children || []) if (typeof c !== 'string') { if (pred(c)) out.push(c); all(c, pred, out); } return out; };
const click = (el) => (el.listeners.click || []).forEach((fn) => fn({ stopPropagation() {}, preventDefault() {} }));
const buttons = (root, text) => all(root, (e) => e.tag === 'button' && e.textContent.startsWith(text));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const away = parseSupport(fixture('away-detail.html'));
  const inn = parseSupport(fixture('support-detail.html'));
  const c = parseCombined(fixture('complete.html'));
  const out = away.entries.flatMap(([, e]) => e.stacks);
  const received = inn.entries.flatMap(([, e]) => e.stacks);
  const villages = c.entries.map(([, v]) => v);
  /** @type {HTMLElement | null} */
  let host = null;
  const calls = [];
  const toasts = [];
  const copied = [];
  const popup = createPopup({
    t: makeTranslator('en'),
    show: (_id, el) => { host = el; },
    mobile: false,
    infoUrl: (s, id) => `/info/${s}/${id}`,
    ownVillageUrl: (id) => `/own/${id}`,
    toast: (m) => toasts.push(['ok', m]),
    errorToast: (m) => toasts.push(['error', m]),
    onRefresh: () => {},
    recall: async (form, stacks) => { calls.push({ form, ids: stacks.map((s) => s.id) }); return { ok: true }; },
    copy: async (text) => { copied.push(text); return true; },
  });
  popup.render({
    status: 'done', units: c.units, summary: summary(c.units, villages, out, received), out, in: received,
    forms: { out: away.form, in: inn.form }, returningTypes: [['back', 1200], ['return', 30]],
    farm: { used: 900, max: 1200, free: 300, full: 1, villages: 2, most: [{ place: { id: 1, name: 'A', x: 500, y: 500 }, free: 300 }] }, group: null, own: new Map([...away.entries.map(([id, e]) => [id, e.village])]), villages: villages.length, time: '12:00', warnings: [],
  });
  return { host: () => host, calls, toasts, copied, out, received };
}

test('popup: one group row per player; opening one shows its villages (summed), not the own villages', () => {
  const { host } = setup();
  const groups = all(host(), (e) => e.tag === 'tr' && e.className.includes('tto-group'));
  assert.equal(groups.length, 5); // Players A-D + your own villages
  const c = groups.find((g) => g.textContent.includes('Player C'));
  click(c);
  const subs = all(host(), (e) => e.tag === 'tr' && e.className.includes('tto-sub'));
  assert.equal(subs.length, 2);
});

test('popup: "Withdraw all" on a group = ONE request with every stack of that group; they leave the list', async () => {
  const { host, calls, toasts, out } = setup();
  const c = all(host(), (e) => e.tag === 'tr' && e.className.includes('tto-group')).find((g) => g.textContent.includes('Player C'));
  const btn = all(c, (e) => e.tag === 'button' && e.textContent === 'Withdraw all')[0];
  assert.ok(btn);
  click(btn);
  click(btn); // a second click while the first is open sends nothing
  await sleep(250);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].ids.sort(), out.filter((s) => s.owner?.name === 'Player C').map((s) => s.id).sort());
  assert.ok(!host().textContent.includes('Player C'));
  assert.deepEqual(toasts, [['ok', 'Withdraw: 2 villages (2 stacks)']]); // TW's own toast, no box
  assert.ok(!all(host(), (e) => (e.className || '').includes('tto-error')).length);
});

test('popup: "all shown" asks again first, then sends ONE request with everything shown', async () => {
  const { host, calls, out } = setup();
  const [all1] = buttons(host(), 'Withdraw all shown');
  click(all1);
  assert.equal(calls.length, 0);
  const [sure] = buttons(host(), 'Sure?');
  assert.ok(sure);
  click(sure);
  await sleep(250);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ids.length, out.length);
});

test('popup: grouped by village, each row is one village with its own button (no rows under it)', () => {
  const { host } = setup();
  const select = all(host(), (e) => e.tag === 'select')[0];
  select.listeners.change[0]({ target: { value: 'village' } });
  const groups = all(host(), (e) => e.tag === 'tr' && e.className.includes('tto-group'));
  assert.ok(groups.every((g) => g.className.includes('tto-flat')));
  assert.ok(groups.every((g) => all(g, (e) => e.tag === 'button').map((b) => b.textContent).join() === 'Share,Withdraw'));
});

test('popup: the summary has no "received" row when only own villages support each other', () => {
  const { host } = setup();
  const sum = all(host(), (e) => e.tag === 'table' && e.className.includes('tto-sum'))[0];
  assert.ok(sum.textContent.includes('In your other villages'));
  assert.ok(!sum.textContent.includes('Received from others'));
});

test('popup: support between your own villages withdrawn on "My support" also leaves "Support in my villages"', async () => {
  const { host, calls, received } = setup();
  const ownGroup = all(host(), (e) => e.tag === 'tr' && e.className.includes('tto-group')).find((g) => g.textContent.includes('Your own villages'));
  // Make the fixture's own-to-own stack the one standing in the other tab (same stack id).
  click(all(ownGroup, (e) => e.tag === 'button' && e.textContent === 'Withdraw all')[0]);
  await sleep(250);
  const tabIn = buttons(host(), 'Support in my villages')[0];
  assert.equal(calls.length, 1);
  const before = received.length;
  const left = received.filter((s) => !calls[0].ids.includes(s.id)).length;
  assert.ok(tabIn.textContent.includes(`(${left})`), `${tabIn.textContent} (was ${before})`);
});

test('popup: a refused withdraw -> TW error toast, the stacks stay', async () => {
  const away = parseSupport(fixture('away-detail.html'));
  const c = parseCombined(fixture('complete.html'));
  const out = away.entries.flatMap(([, e]) => e.stacks);
  let host = null;
  const toasts = [];
  const popup = createPopup({
    t: makeTranslator('en'), show: (_id, el) => { host = el; }, mobile: false, infoUrl: () => '', ownVillageUrl: () => '',
    toast: (m) => toasts.push(['ok', m]), errorToast: (m) => toasts.push(['error', m]), onRefresh: () => {},
    recall: async () => ({ ok: false, reason: 'game', message: 'Not possible' }), copy: async () => true,
  });
  popup.render({ status: 'done', units: c.units, summary: summary(c.units, c.entries.map(([, v]) => v), out, []), out, in: [], forms: { out: away.form, in: null }, returningTypes: [], farm: { used: 0, max: 0, free: 0, full: 0, villages: 0, most: [] }, group: 'Offense', own: new Map(), villages: 2, time: '', warnings: [] });
  click(all(host, (e) => e.tag === 'button' && e.textContent === 'Withdraw all')[0]);
  await sleep(250);
  assert.deepEqual(toasts, [['error', 'Not possible']]);
  assert.equal(all(host, (e) => e.tag === 'tr' && e.className.includes('tto-group')).length, 5);
});

test('popup: summary rows on the way / returning; "returning" says what it is made of', () => {
  const { host } = setup();
  const sum = all(host(), (e) => e.tag === 'table' && e.className.includes('tto-sum'))[0];
  const ret = all(sum, (e) => e.tag === 'td' && e.textContent === 'Returning')[0];
  assert.ok(all(sum, (e) => e.tag === 'td' && e.textContent === 'On the way').length === 1);
  assert.equal(ret.attrs.title, 'Your own troops coming home\nSupport you withdrew: 1.200 Pop.\nAttacks coming home: 30 Pop.');
});

test('popup: farm space in one line (free of max, used, full villages), the most free villages on hover', () => {
  const { host } = setup();
  const farm = all(host(), (e) => e.className === 'tto-farm')[0];
  assert.equal(farm.textContent, 'Farm space free: 300 of 1.200 (900 used) · 1 village full');
  assert.equal(farm.attrs.title, 'Most free space:\nA (500|500): 300');
});

test('popup: links open in a new tab, so the popup stays', () => {
  const { host } = setup();
  const links = all(host(), (e) => e.tag === 'a' && !String(e.attrs.href).startsWith('#'));
  assert.ok(links.length > 0);
  assert.ok(links.every((a) => a.attrs.target === '_blank' && a.attrs.rel === 'noopener'));
});

test("popup: Share on a group copies that player's BBCode, without opening the group or sending anything", async () => {
  const { host, calls, toasts, copied } = setup();
  const c = all(host(), (e) => e.tag === 'tr' && e.className.includes('tto-group')).find((g) => g.textContent.includes('Player C'));
  click(all(c, (e) => e.tag === 'button' && e.textContent === 'Share')[0]);
  await sleep(0);
  assert.equal(copied.length, 1);
  assert.ok(copied[0].startsWith('[b]My support at [player]Player C[/player]'), copied[0]);
  assert.equal(calls.length, 0);
  assert.equal(all(host(), (e) => e.tag === 'tr' && e.className.includes('tto-sub')).length, 0);
  assert.deepEqual(toasts, [['ok', 'Copied as BBCode: paste it in a mail or forum post']]);
});

test('popup: "Share all shown" copies one row per group shown (search applies)', async () => {
  const { host, copied } = setup();
  const search = all(host(), (e) => e.tag === 'input')[0];
  search.listeners.input[0]({ target: { value: 'Player C' } });
  click(buttons(host(), 'Share all shown')[0]);
  await sleep(0);
  assert.equal(copied.length, 1);
  assert.ok(copied[0].includes('[player]Player C[/player]'));
  assert.ok(!copied[0].includes('Player A'));
});

test('popup: a refused clipboard -> error toast', async () => {
  let host = null;
  const toasts = [];
  const c = parseCombined(fixture('complete.html'));
  const away = parseSupport(fixture('away-detail.html'));
  const out = away.entries.flatMap(([, e]) => e.stacks);
  const popup = createPopup({
    t: makeTranslator('en'), show: (_id, el) => { host = el; }, mobile: false, infoUrl: () => '', ownVillageUrl: () => '',
    toast: (m) => toasts.push(['ok', m]), errorToast: (m) => toasts.push(['error', m]), onRefresh: () => {},
    recall: async () => ({ ok: true }), copy: async () => false,
  });
  popup.render({ status: 'done', units: c.units, summary: summary(c.units, c.entries.map(([, v]) => v), out, []), out, in: [], forms: { out: away.form, in: null }, returningTypes: [], farm: { used: 0, max: 0, free: 0, full: 0, villages: 0, most: [] }, group: null, own: new Map(), villages: 2, time: '', warnings: [] });
  click(buttons(host, 'Share all shown')[0]);
  await sleep(0);
  assert.deepEqual(toasts, [['error', 'Could not copy to the clipboard.']]);
});
