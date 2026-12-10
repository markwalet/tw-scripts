// troop-overview/ui/popup.js — the Troop Overview popup (native TW look). Shown ONCE in
// TW's dialog; the summary and controls are rebuilt on a new read or a recall, the list
// below them on every filter change (typing keeps its focus). TW-specific calls (dialog,
// links, the recall request) come in through `deps`, from the adapter.
//
// Under a group you see villages (the other end, each with its total), never the own
// villages that make them up. Recall works on what you see: a village, a group, or all
// shown; each click is ONE request (the game's own form, all stacks of it at once), only
// while no other request is open, at most one per 200 ms. "All shown" asks again first.
// Share copies what you see as BBCode (core/share.js): one group, or every group shown.
// Links open in a new tab: the popup stays.

import { h, injectStyle } from '../../shared/dom.js';
import { fill } from '../core/i18n.js';
import { fmt, groupStacks, placeLabel, villagesOf, afterRecall } from '../core/troops.js';
import { shareGroup, shareAll } from '../core/share.js';

/** @typedef {import('../core/parse-units.js').Unit} Unit */
/** @typedef {import('../core/parse-units.js').Stack} Stack */
/** @typedef {import('../core/parse-units.js').Place} Place */
/** @typedef {import('../core/troops.js').Group} Group */
/** @typedef {import('../core/troops.js').GroupBy} GroupBy */
/** @typedef {import('../core/troops.js').VillageTotal} VillageTotal */
/** @typedef {import('../core/recall.js').RecallForm} RecallForm */
/** @typedef {import('../core/recall.js').RecallOutcome} RecallOutcome */
/**
 * @typedef {{ status: 'loading' } | { status: 'refused', reason: string } | { status: 'error' }
 *   | { status: 'done', units: Unit[], summary: ReturnType<typeof import('../core/troops.js').summary>,
 *       out: Stack[], in: Stack[], forms: { out: RecallForm | null, in: RecallForm | null },
 *       returningTypes: Array<[string, number]>,
 *       farm: ReturnType<typeof import('../core/troops.js').farmSpace>, group: string | null,
 *       own: Map<number, Place>, villages: number, time: string, warnings: string[] }} View
 *   returningTypes: what "returning" is made of, pop per command type (back, other_back, return…)
 */
/** @typedef {Extract<View, { status: 'done' }>} Done */

/** Villages shown per open group before "show more" (a big group holds hundreds). */
const PAGE = 50;
/** Click lock after each recall (approved-scripts pattern). */
const LOCK_MS = 200;
/** "All shown" needs a second click within this time. */
const CONFIRM_MS = 4000;

const CSS = `
.tto-root{font:12px/1.4 Verdana,Arial,sans-serif;color:#000;width:min(780px,calc(100vw - 40px));box-sizing:border-box}
.tto-root *{box-sizing:border-box}
.tto-root h3{margin:0;font-size:14px}
.tto-root .tto-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.tto-root .tto-head .tto-muted{flex:1}
.tto-root .tto-muted{color:#7d5a29;font-size:11px}
.tto-root .tto-error{background:#f8d8d0;border:1px solid #b5482b;padding:6px 8px;margin:6px 0}
.tto-root .tto-warn{margin:6px 0;padding-left:18px;color:#7d3a00;font-size:11px}
.tto-root table.vis{width:100%}
.tto-root .tto-sum td,.tto-root .tto-sum th{text-align:right;white-space:nowrap;padding:2px 4px}
.tto-root .tto-sum td:first-child,.tto-root .tto-sum th:first-child{text-align:left}
.tto-root .tto-sum .tto-zero{color:#b09a70}
.tto-root .tto-sum tr.tto-total td{font-weight:bold;border-top:1px solid #c1a264}
.tto-root .tto-sum tr.tto-received td{font-style:italic}
.tto-root .tto-farm{margin:4px 0 0;font-size:11px}
.tto-root .tto-farm b{font-size:12px}
.tto-root .tto-tabs{display:flex;gap:4px;margin:10px 0 0}
.tto-root .tto-tabs .btn{flex:1}
.tto-root .tto-tabs .btn.tto-on{background:#c1a264;color:#000;font-weight:bold}
.tto-root .tto-controls{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0;background:#fff5da;border:1px solid #c1a264;padding:5px 6px}
.tto-root .tto-controls input[type=text]{flex:1;min-width:160px}
.tto-root .tto-bar{display:flex;align-items:center;gap:8px;margin:4px 0}
.tto-root .tto-bar .tto-muted{flex:1}
.tto-root .tto-list{max-height:50vh;overflow:auto}
.tto-root .tto-group{cursor:pointer}
.tto-root .tto-group:hover td{background:#fff5da}
.tto-root .tto-group.tto-flat{cursor:default}
.tto-root .tto-group td{padding:3px 4px;vertical-align:middle}
.tto-root .tto-arrow{display:inline-block;width:11px;color:#7d5a29}
.tto-root .tto-num{text-align:right;white-space:nowrap}
.tto-root .tto-act{text-align:right;white-space:nowrap;width:1%}
.tto-root .tto-act .btn{padding:1px 6px;font-size:11px}
.tto-root .tto-act .btn+.btn{margin-left:3px}
.tto-root .tto-sub td{padding:2px 4px 2px 18px;background:#f8efd5;font-size:11px;vertical-align:middle}
.tto-root .tto-units{display:flex;flex-wrap:wrap;gap:2px 8px}
.tto-root .tto-u{white-space:nowrap}
.tto-root .tto-u img{width:16px;height:16px;vertical-align:-3px;margin-right:2px}
.tto-mobile,.mobile .tto-root{width:100%}
.tto-mobile .tto-list,.mobile .tto-list{max-height:none}
.tto-mobile .tto-act .btn,.mobile .tto-act .btn{min-height:32px}
`;

/**
 * @param {{
 *   t: (key: string) => string,
 *   show: (id: string, host: HTMLElement, onClose: () => void) => void,
 *   mobile: boolean,
 *   infoUrl: (screen: string, id: number) => string,
 *   ownVillageUrl: (id: number) => string,
 *   toast: (msg: string) => void,
 *   errorToast: (msg: string) => void,
 *   onRefresh: () => void,
 *   recall: (form: RecallForm, stacks: Stack[]) => Promise<RecallOutcome>,
 *   copy: (text: string) => Promise<boolean>,
 * }} deps
 */
export function createPopup({ t, show, mobile, infoUrl, ownVillageUrl, toast, errorToast, onRefresh, recall, copy }) {
  injectStyle('tto-style', CSS);
  const host = h('div', { className: `tto-root${mobile ? ' tto-mobile' : ''}` });
  let shown = false;

  /** Filters survive a refresh. */
  const state = {
    dir: /** @type {'out' | 'in'} */ ('out'),
    by: /** @type {GroupBy} */ ('player'),
    unit: '',
    query: '',
    /** @type {Map<string, number>} open group key -> villages shown */
    open: new Map(),
    /** A recall request is open, or its click lock runs. */
    busy: false,
    /** When "all shown" was clicked once (0 = not armed). */
    armed: 0,
  };
  /** @type {View} */
  let view = { status: 'loading' };
  /** @type {HTMLElement | null} */
  let listEl = null;

  const refreshBtn = () => h('button', { className: 'btn', type: 'button', text: t('refresh'), disabled: view.status === 'loading' || state.busy ? 'disabled' : null, on: { click: onRefresh } });
  const head = (/** @type {string} */ sub) => h('div', { className: 'tto-head' }, [h('h3', { text: t('scriptName') }), h('span', { className: 'tto-muted', text: sub }), refreshBtn()]);

  /** Nonzero units as icon + count. @param {Unit[]} units @param {number[]} counts */
  const unitChips = (units, counts) =>
    h('span', { className: 'tto-units' }, units.flatMap((u, i) => (counts[i] ? [h('span', { className: 'tto-u', title: u.title }, [h('img', { src: u.img, alt: '' }), fmt(counts[i])])] : [])));

  /** A link in a new tab (the popup stays). @param {string} href @param {string} text */
  const link = (href, text) => h('a', { href, text, target: '_blank', rel: 'noopener', on: { click: (/** @type {Event} */ e) => e.stopPropagation() } });

  /** @param {Done} v */
  const shareOpts = (v) => ({ units: v.units, dir: state.dir, by: state.by, own: v.own, t });

  /** Copies BBCode made on click (what is shown then). @param {() => string} make @param {string} label @param {string} title */
  const shareButton = (make, label, title) => h('button', {
    className: 'btn', type: 'button', text: label, title,
    on: { click: (/** @type {Event} */ e) => { e.stopPropagation(); copy(make()).then((ok) => (ok ? toast(t('shared')) : errorToast(t('shareFailed')))); } },
  });

  const formOf = (/** @type {Done} */ v) => v.forms[state.dir];

  /**
   * One recall button: all `stacks` in one request.
   * @param {Done} v @param {Stack[]} stacks @param {string} label @param {string} title
   */
  function recallButton(v, stacks, label, title) {
    const form = formOf(v);
    return h('button', {
      className: 'btn', type: 'button', text: label, title,
      disabled: !form || state.busy || !stacks.length ? 'disabled' : null,
      on: { click: (/** @type {Event} */ e) => { e.stopPropagation(); if (form) doRecall(v, form, stacks); } },
    });
  }

  /** @param {Done} v @param {RecallForm} form @param {Stack[]} stacks */
  function doRecall(v, form, stacks) {
    if (state.busy || view !== v) return;
    state.busy = true;
    state.armed = 0;
    const dir = state.dir;
    const villages = new Set(stacks.map((s) => s.other.id)).size;
    let answered = false;
    let unlocked = false;
    const done = () => { if (answered && unlocked) { state.busy = false; render(view); } };
    setTimeout(() => { unlocked = true; done(); }, LOCK_MS);
    render(view);
    recall(form, stacks).then((o) => {
      answered = true;
      if (o.ok) {
        const gone = new Set(stacks.map((s) => s.id));
        // Only the read it was sent from (a refresh since then already shows it). Support
        // between your own villages is on both tabs (same stack id): gone from both.
        if (view === v) {
          view = { ...v, out: v.out.filter((s) => !gone.has(s.id)), in: v.in.filter((s) => !gone.has(s.id)), summary: afterRecall(v.units, v.summary, stacks, dir) };
        }
        toast(fill(t('recalled'), { action: form.submitLabel, villages: fmt(villages), stacks: fmt(stacks.length) }));
      } else {
        errorToast(o.reason === 'game' && o.message ? o.message : t(`recallFailed_${o.reason}`));
      }
      done();
    });
  }

  /** A row's explanation; "returning" also says what it is made of (at the last read). @param {Done} v @param {string} label */
  function rowTitle(v, label) {
    const base = t(`${label}Title`) === `${label}Title` ? '' : t(`${label}Title`);
    if (label !== 'rowReturning' || !v.returningTypes.length) return base || null;
    const parts = v.returningTypes.map(([type, pop]) => `${t(`returnType_${type}`) === `returnType_${type}` ? type : t(`returnType_${type}`)}: ${fmt(pop)} ${t('pop')}`);
    return `${base}\n${parts.join('\n')}`;
  }

  /** @param {Done} v */
  function summaryTable(v) {
    const rows = /** @type {const} */ ([['home', 'rowHome'], ['ownVillages', 'rowOwnVillages'], ['others', 'rowOthers'], ['going', 'rowGoing'], ['returning', 'rowReturning'], ['total', 'rowTotal'], ['received', 'rowReceived']]);
    // Only the units the account has anywhere (a column of zeros says nothing).
    const cols = v.units.map((_, i) => i).filter((i) => rows.some(([k]) => v.summary[k].counts[i] > 0));
    return h('table', { className: 'vis tto-sum' }, [
      h('tr', {}, [h('th', {}), ...cols.map((i) => h('th', { title: v.units[i].title }, [h('img', { src: v.units[i].img, alt: v.units[i].key })])), h('th', { title: t('popTitle'), text: t('pop') })]),
      ...rows.filter(([k]) => k !== 'received' || v.summary.received.pop > 0).map(([k, label]) =>
        h('tr', { className: k === 'total' ? 'tto-total' : k === 'received' ? 'tto-received' : '' }, [
          h('td', { text: t(label), title: rowTitle(v, label) }),
          ...cols.map((i) => {
            const n = v.summary[k].counts[i];
            return h('td', { className: n ? '' : 'tto-zero', text: fmt(n) });
          }),
          h('td', { text: fmt(v.summary[k].pop) }),
        ])),
    ]);
  }

  /** One line: farm space used / max, free, full villages; the most free ones on hover. @param {Done} v */
  function farmLine(v) {
    const f = v.farm;
    if (!f.villages) return null;
    const title = f.most.length ? [t('farmMost'), ...f.most.map((m) => `${placeLabel(m.place)}: ${fmt(m.free)}`)].join('\n') : null;
    return h('div', { className: 'tto-farm', title }, [
      `${t('farm')} `,
      h('b', { text: fmt(f.free) }),
      ` ${fill(t('farmFree'), { used: fmt(f.used), max: fmt(f.max) })}`,
      f.full ? h('span', { className: 'tto-muted', text: ` · ${f.full === 1 ? t('farmFullOne') : fill(t('farmFull'), { n: fmt(f.full) })}` }) : null,
    ].filter((x) => x != null));
  }

  /** @param {Done} v */
  function controls(v) {
    const reset = () => { state.open.clear(); state.armed = 0; };
    const tab = (/** @type {'out' | 'in'} */ dir, /** @type {string} */ key, /** @type {number} */ n) =>
      h('button', { className: `btn${state.dir === dir ? ' tto-on' : ''}`, type: 'button', text: fill(t(key), { n: fmt(n) }), on: { click: () => { state.dir = dir; reset(); render(view); } } });
    const select = (/** @type {Array<[string, string]>} */ options, /** @type {string} */ value, /** @type {(v: string) => void} */ set) =>
      h('select', { on: { change: (/** @type {Event} */ e) => { set(/** @type {HTMLSelectElement} */ (e.target).value); reset(); renderList(); } } },
        options.map(([val, label]) => h('option', { value: val, selected: val === value ? 'selected' : null, text: label })));
    const search = h('input', { type: 'text', placeholder: t('search'), value: state.query, on: { input: (/** @type {Event} */ e) => { state.query = /** @type {HTMLInputElement} */ (e.target).value; reset(); renderList(); } } });
    return [
      h('div', { className: 'tto-tabs' }, [tab('out', 'tabOut', v.out.length), tab('in', 'tabIn', v.in.length)]),
      h('div', { className: 'tto-controls' }, [
        h('label', {}, [`${t('groupBy')} `, select([['player', t('byPlayer')], ['tribe', t('byTribe')], ['village', t('byVillage')], ['own', t(state.dir === 'out' ? 'byOwnOut' : 'byOwnIn')]], state.by, (x) => { state.by = /** @type {GroupBy} */ (x); })]),
        select([['', t('anyUnit')], ...v.units.map((u) => /** @type {[string, string]} */ ([u.key, u.title || u.key]))], state.unit, (x) => { state.unit = x; }),
        search,
      ]),
    ];
  }

  /** The bar (what is shown + recall all shown) and the groups for the current filters. */
  function renderList() {
    if (view.status !== 'done' || !listEl) return;
    const v = view;
    const stacks = state.dir === 'out' ? v.out : v.in;
    const r = groupStacks(stacks, { by: state.by, query: state.query, unit: state.unit, units: v.units, own: v.own });
    const shownStacks = r.groups.flatMap((g) => g.stacks);
    const villages = new Set(shownStacks.map((s) => s.other.id)).size;
    const form = formOf(v);
    const armed = state.armed && Date.now() - state.armed < CONFIRM_MS;
    const allBtn = form && shownStacks.length
      ? h('button', {
        className: 'btn', type: 'button',
        text: fill(t(armed ? 'recallAllShownSure' : 'recallAllShown'), { action: form.submitLabel, villages: fmt(villages) }),
        disabled: state.busy ? 'disabled' : null,
        on: { click: () => {
          if (Date.now() - state.armed < CONFIRM_MS) { doRecall(v, form, shownStacks); return; }
          state.armed = Date.now();
          renderList();
          setTimeout(() => { if (state.armed && Date.now() - state.armed >= CONFIRM_MS) { state.armed = 0; renderList(); } }, CONFIRM_MS + 50);
        } },
      })
      : null;

    const rows = [];
    for (const g of r.groups) {
      const flat = state.by === 'village';
      const n = flat ? undefined : state.open.get(g.key);
      rows.push(groupRow(g, n != null, flat, v));
      if (n == null) continue;
      const vs = villagesOf(g.stacks, v.units);
      for (const x of vs.slice(0, n)) rows.push(villageRow(x, v));
      if (vs.length > n) {
        rows.push(h('tr', { className: 'tto-sub' }, [h('td', { colspan: '5' }, [
          h('a', { href: '#', text: fill(t('showMore'), { n: fmt(Math.min(PAGE, vs.length - n)) }), on: { click: (/** @type {Event} */ e) => { e.preventDefault(); state.open.set(g.key, n + PAGE); renderList(); } } }),
        ])]));
      }
    }
    listEl.replaceChildren(
      h('div', { className: 'tto-bar' }, [
        h('span', { className: 'tto-muted', text: fill(t('found'), { groups: fmt(r.groups.length), villages: fmt(villages), pop: fmt(r.pop) }) }),
        r.groups.length ? shareButton(() => shareAll(r.groups, shareOpts(v)), t('shareAllShown'), t('shareAllShownTitle')) : null,
        allBtn,
      ].filter((x) => x != null)),
      rows.length
        ? h('table', { className: 'vis' }, rows)
        : h('p', { className: 'tto-muted', text: t(stacks.length ? 'nothing' : 'none') }),
    );
  }

  /** @param {Group} g @param {boolean} open @param {boolean} flat  one village per group (no rows under it) @param {Done} v */
  function groupRow(g, open, flat, v) {
    const name = g.label === '' ? h('b', { text: t('ownVillages') })
      : g.label === '-' ? h('i', { text: t('noTribe') })
      : g.link ? link(g.by === 'own' ? ownVillageUrl(g.link.id) : infoUrl(g.link.screen, g.link.id), g.label) : h('span', { text: g.label });
    const form = formOf(v);
    const count = flat ? (g.villages === 1 ? t('fromVillagesOne') : fill(t('fromVillagesN'), { n: fmt(g.villages) }))
      : g.villages === 1 ? t('villagesOne') : fill(t('villagesN'), { n: fmt(g.villages) });
    return h('tr', {
      className: `tto-group${flat ? ' tto-flat' : ''}`,
      on: flat ? {} : { click: () => { if (open) state.open.delete(g.key); else state.open.set(g.key, PAGE); renderList(); } },
    }, [
      h('td', {}, [flat ? null : h('span', { className: 'tto-arrow', text: open ? '▾' : '▸' }), name, g.sub ? h('span', { className: 'tto-muted', text: ` ${g.by === 'player' ? `[${g.sub}]` : g.sub}` }) : null].filter((x) => x != null)),
      h('td', { className: 'tto-num tto-muted', text: count }),
      h('td', { className: 'tto-num', title: t('popTitle'), text: `${fmt(g.pop)} ${t('pop')}` }),
      h('td', {}, [unitChips(v.units, g.counts)]),
      h('td', { className: 'tto-act' }, [
        shareButton(() => shareGroup(g, shareOpts(v)), t('share'), t('shareTitle')),
        form ? recallButton(v, g.stacks, flat ? form.submitLabel : fill(t('recallAll'), { action: form.submitLabel }), fill(t('recallTitle'), { villages: fmt(g.villages), stacks: fmt(g.stacks.length) })) : null,
      ].filter((x) => x != null)),
    ]);
  }

  /** One village on the other end with its total. @param {VillageTotal} x @param {Done} v */
  function villageRow(x, v) {
    const form = formOf(v);
    const cells = [link(infoUrl('info_village', x.other.id), placeLabel(x.other))];
    if (x.owner && state.by !== 'player') cells.push(h('span', { className: 'tto-muted', text: ` ${x.owner.name}${x.tribe ? ` [${x.tribe.tag}]` : ''}` }));
    const from = x.stacks.length === 1 ? v.own.get(x.stacks[0].at) : null;
    return h('tr', { className: 'tto-sub' }, [
      h('td', {}, cells),
      h('td', { className: 'tto-num tto-muted', text: state.by === 'own' ? (Number.isFinite(x.stacks[0].distance) ? fill(t('fields'), { n: x.stacks[0].distance }) : '')
        : x.stacks.length === 1 ? (from ? placeLabel(from) : '') : fill(t('fromVillagesN'), { n: fmt(x.stacks.length) }) }),
      h('td', { className: 'tto-num', text: `${fmt(x.pop)} ${t('pop')}` }),
      h('td', {}, [unitChips(v.units, x.counts)]),
      h('td', { className: 'tto-act' }, [form ? recallButton(v, x.stacks, form.submitLabel, fill(t('recallTitle'), { villages: '1', stacks: fmt(x.stacks.length) })) : null].filter((y) => y != null)),
    ]);
  }

  /** @param {View} next */
  function render(next) {
    view = next;
    /** @type {Array<Node | null>} */
    let body;
    if (view.status === 'loading') body = [head(t('loading'))];
    else if (view.status === 'refused') body = [head(''), h('div', { className: 'tto-error', text: view.reason })];
    else if (view.status === 'error') body = [head(''), h('div', { className: 'tto-error', text: t('failed') })];
    else {
      listEl = h('div', { className: 'tto-list' });
      body = [
        head(fill(t(view.group ? 'readAtGroup' : 'readAt'), { group: view.group ?? '', villages: fmt(view.villages), time: view.time })),
        view.warnings.length ? h('ul', { className: 'tto-warn' }, view.warnings.map((w) => h('li', { text: w }))) : null,
        summaryTable(view),
        farmLine(view),
        ...controls(view),
        listEl,
      ];
    }
    host.replaceChildren(...body.filter((x) => x != null));
    renderList();
    if (!shown) {
      shown = true;
      show('troop_overview', host, () => { shown = false; });
    }
  }

  return { render };
}
