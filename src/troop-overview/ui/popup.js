// troop-overview/ui/popup.js — the Troop Overview popup (native TW look). Shown ONCE in
// TW's dialog; the summary and controls are rebuilt only on a new read, the list below
// them on every filter change (typing keeps its focus). TW-specific calls (dialog, links)
// come in through `deps`, from the adapter.

import { h, injectStyle } from '../../shared/dom.js';
import { fill } from '../core/i18n.js';
import { fmt, groupStacks, placeLabel, popOf } from '../core/troops.js';

/** @typedef {import('../core/parse-units.js').Unit} Unit */
/** @typedef {import('../core/parse-units.js').Stack} Stack */
/** @typedef {import('../core/parse-units.js').Place} Place */
/** @typedef {import('../core/troops.js').Group} Group */
/** @typedef {import('../core/troops.js').GroupBy} GroupBy */
/**
 * @typedef {{ status: 'loading' } | { status: 'refused', reason: string } | { status: 'error' }
 *   | { status: 'done', units: Unit[], summary: ReturnType<typeof import('../core/troops.js').summary>,
 *       out: Stack[], in: Stack[], own: Map<number, Place>, villages: number, time: string, warnings: string[] }} View
 */

/** Stacks shown per open group before "show more" (a big group holds hundreds). */
const PAGE = 50;

const CSS = `
.tto-root{font:12px/1.4 Verdana,Arial,sans-serif;color:#000;width:min(760px,calc(100vw - 40px));box-sizing:border-box}
.tto-root *{box-sizing:border-box}
.tto-root h3{margin:0;font-size:14px}
.tto-root .tto-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.tto-root .tto-head .tto-muted{flex:1}
.tto-root .tto-muted{color:#7d5a29;font-size:11px}
.tto-root .tto-error{background:#f8d8d0;border:1px solid #b5482b;padding:6px 8px;margin:8px 0}
.tto-root .tto-warn{margin:6px 0;padding-left:18px;color:#7d3a00;font-size:11px}
.tto-root table.vis{width:100%}
.tto-root .tto-sum td,.tto-root .tto-sum th{text-align:right;white-space:nowrap;padding:2px 4px}
.tto-root .tto-sum td:first-child,.tto-root .tto-sum th:first-child{text-align:left}
.tto-root .tto-sum .tto-zero{color:#b09a70}
.tto-root .tto-sum tr.tto-total td{font-weight:bold;border-top:1px solid #c1a264}
.tto-root .tto-tabs{display:flex;gap:4px;margin:10px 0 0}
.tto-root .tto-tabs .btn{flex:1}
.tto-root .tto-tabs .btn.tto-on{background:#c1a264;color:#000;font-weight:bold}
.tto-root .tto-controls{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0;background:#fff5da;border:1px solid #c1a264;padding:5px 6px}
.tto-root .tto-controls input[type=text]{flex:1;min-width:160px}
.tto-root .tto-list{max-height:52vh;overflow:auto}
.tto-root .tto-group{cursor:pointer}
.tto-root .tto-group:hover td{background:#fff5da}
.tto-root .tto-group td{padding:3px 4px;vertical-align:middle}
.tto-root .tto-arrow{display:inline-block;width:10px;color:#7d5a29}
.tto-root .tto-num{text-align:right;white-space:nowrap}
.tto-root .tto-stack td{padding:2px 4px 2px 18px;background:#f8efd5;font-size:11px;vertical-align:middle}
.tto-root .tto-units{display:flex;flex-wrap:wrap;gap:2px 8px}
.tto-root .tto-u{white-space:nowrap}
.tto-root .tto-u img{width:16px;height:16px;vertical-align:-3px;margin-right:2px}
.tto-mobile,.mobile .tto-root{width:100%}
.tto-mobile .tto-list,.mobile .tto-list{max-height:none}
`;

/**
 * @param {{
 *   t: (key: string) => string,
 *   show: (id: string, host: HTMLElement, onClose: () => void) => void,
 *   mobile: boolean,
 *   infoUrl: (screen: string, id: number) => string,
 *   ownVillageUrl: (id: number) => string,
 *   onRefresh: () => void,
 * }} deps
 */
export function createPopup({ t, show, mobile, infoUrl, ownVillageUrl, onRefresh }) {
  injectStyle('tto-style', CSS);
  const host = h('div', { className: `tto-root${mobile ? ' tto-mobile' : ''}` });
  let shown = false;

  /** Filters survive a refresh. */
  const state = {
    dir: /** @type {'out' | 'in'} */ ('out'),
    by: /** @type {GroupBy} */ ('player'),
    unit: '',
    query: '',
    /** @type {Map<string, number>} open group key -> stacks shown */
    open: new Map(),
  };
  /** @type {View} */
  let view = { status: 'loading' };
  /** @type {HTMLElement | null} */
  let listEl = null;
  /** @type {HTMLElement | null} */
  let foundEl = null;

  const refreshBtn = () => h('button', { className: 'btn', type: 'button', text: t('refresh'), disabled: view.status === 'loading' ? 'disabled' : null, on: { click: onRefresh } });
  const head = (/** @type {string} */ sub) => h('div', { className: 'tto-head' }, [h('h3', { text: t('scriptName') }), h('span', { className: 'tto-muted', text: sub }), refreshBtn()]);

  /** Nonzero units as icon + count. @param {Unit[]} units @param {number[]} counts */
  const unitChips = (units, counts) =>
    h('span', { className: 'tto-units' }, units.flatMap((u, i) => (counts[i] ? [h('span', { className: 'tto-u', title: u.title }, [h('img', { src: u.img, alt: '' }), fmt(counts[i])])] : [])));

  /** @param {string} href @param {string} text */
  const link = (href, text) => h('a', { href, text, on: { click: (/** @type {Event} */ e) => e.stopPropagation() } });

  /** @param {Extract<View, { status: 'done' }>} v */
  function summaryTable(v) {
    const rows = /** @type {const} */ ([['home', 'rowHome'], ['away', 'rowAway'], ['moving', 'rowMoving'], ['total', 'rowTotal'], ['received', 'rowReceived']]);
    // Only the units the account has anywhere (a column of zeros says nothing).
    const cols = v.units.map((_, i) => i).filter((i) => rows.some(([k]) => v.summary[k].counts[i] > 0));
    return h('table', { className: 'vis tto-sum' }, [
      h('tr', {}, [h('th', {}), ...cols.map((i) => h('th', { title: v.units[i].title }, [h('img', { src: v.units[i].img, alt: v.units[i].key })])), h('th', { title: t('popTitle'), text: t('pop') })]),
      ...rows.filter(([k]) => k !== 'received' || v.summary.received.pop > 0).map(([k, label]) =>
        h('tr', { className: k === 'total' ? 'tto-total' : '' }, [
          h('td', { text: t(label), title: t(`${label}Title`) === `${label}Title` ? null : t(`${label}Title`) }),
          ...cols.map((i) => {
            const n = v.summary[k].counts[i];
            return h('td', { className: n ? '' : 'tto-zero', text: fmt(n) });
          }),
          h('td', { text: fmt(v.summary[k].pop) }),
        ])),
    ]);
  }

  /** @param {Extract<View, { status: 'done' }>} v */
  function controls(v) {
    const tab = (/** @type {'out' | 'in'} */ dir, /** @type {string} */ key, /** @type {number} */ n) =>
      h('button', { className: `btn${state.dir === dir ? ' tto-on' : ''}`, type: 'button', text: fill(t(key), { n: fmt(n) }), on: { click: () => { state.dir = dir; state.open.clear(); render(view); } } });
    const select = (/** @type {Array<[string, string]>} */ options, /** @type {string} */ value, /** @type {(v: string) => void} */ set) =>
      h('select', { on: { change: (/** @type {Event} */ e) => { set(/** @type {HTMLSelectElement} */ (e.target).value); state.open.clear(); renderList(); } } },
        options.map(([val, label]) => h('option', { value: val, selected: val === value ? 'selected' : null, text: label })));
    const search = h('input', { type: 'text', placeholder: t('search'), value: state.query, on: { input: (/** @type {Event} */ e) => { state.query = /** @type {HTMLInputElement} */ (e.target).value; state.open.clear(); renderList(); } } });
    foundEl = h('span', { className: 'tto-muted' });
    return [
      h('div', { className: 'tto-tabs' }, [tab('out', 'tabOut', v.out.length), tab('in', 'tabIn', v.in.length)]),
      h('div', { className: 'tto-controls' }, [
        h('label', {}, [`${t('groupBy')} `, select([['player', t('byPlayer')], ['tribe', t('byTribe')], ['village', t('byVillage')], ['own', t(state.dir === 'out' ? 'byOwnOut' : 'byOwnIn')]], state.by, (x) => { state.by = /** @type {GroupBy} */ (x); })]),
        select([['', t('anyUnit')], ...v.units.map((u) => /** @type {[string, string]} */ ([u.key, u.title || u.key]))], state.unit, (x) => { state.unit = x; }),
        search,
        foundEl,
      ]),
    ];
  }

  /** The group rows (and the open groups' stacks) for the current filters. */
  function renderList() {
    if (view.status !== 'done' || !listEl || !foundEl) return;
    const v = view;
    const stacks = state.dir === 'out' ? v.out : v.in;
    const r = groupStacks(stacks, { by: state.by, query: state.query, unit: state.unit, units: v.units, own: v.own });
    foundEl.textContent = fill(t('found'), { groups: fmt(r.groups.length), stacks: fmt(r.stacks), pop: fmt(r.pop) });
    const rows = [];
    for (const g of r.groups) {
      const n = state.open.get(g.key);
      rows.push(groupRow(g, n != null, v));
      if (n == null) continue;
      for (const s of g.stacks.slice(0, n)) rows.push(stackRow(s, v));
      if (g.stacks.length > n) {
        rows.push(h('tr', { className: 'tto-stack' }, [h('td', { colspan: '4' }, [
          h('a', { href: '#', text: fill(t('showMore'), { n: fmt(Math.min(PAGE, g.stacks.length - n)) }), on: { click: (/** @type {Event} */ e) => { e.preventDefault(); state.open.set(g.key, n + PAGE); renderList(); } } }),
        ])]));
      }
    }
    listEl.replaceChildren(rows.length
      ? h('table', { className: 'vis' }, rows)
      : h('p', { className: 'tto-muted', text: t(stacks.length ? 'nothing' : 'none') }));
  }

  /** @param {Group} g @param {boolean} open @param {Extract<View, { status: 'done' }>} v */
  function groupRow(g, open, v) {
    const name = g.label === '' ? h('b', { text: t('ownVillages') })
      : g.label === '-' ? h('i', { text: t('noTribe') })
      : g.link ? link(g.by === 'own' ? ownVillageUrl(g.link.id) : infoUrl(g.link.screen, g.link.id), g.label) : h('span', { text: g.label });
    return h('tr', { className: 'tto-group', on: { click: () => { if (open) state.open.delete(g.key); else state.open.set(g.key, PAGE); renderList(); } } }, [
      h('td', {}, [h('span', { className: 'tto-arrow', text: open ? '▾' : '▸' }), name, g.sub ? h('span', { className: 'tto-muted', text: ` ${g.by === 'player' ? `[${g.sub}]` : g.sub}` }) : null]),
      h('td', { className: 'tto-num tto-muted', text: g.villages === 1 ? t('villagesOne') : fill(t('villagesN'), { n: fmt(g.villages) }) }),
      h('td', { className: 'tto-num', title: t('popTitle'), text: `${fmt(g.pop)} ${t('pop')}` }),
      h('td', {}, [unitChips(v.units, g.counts)]),
    ]);
  }

  /** One stack: where it stands (or came from) and the own village, distance, units. @param {Stack} s @param {Extract<View, { status: 'done' }>} v */
  function stackRow(s, v) {
    const at = v.own.get(s.at);
    const other = [link(infoUrl('info_village', s.other.id), placeLabel(s.other))];
    if (s.owner && state.by !== 'player') other.push(h('span', { className: 'tto-muted', text: ` ${s.owner.name}${s.tribe ? ` [${s.tribe.tag}]` : ''}` }));
    const mine = at ? link(ownVillageUrl(at.id), placeLabel(at)) : h('span', { text: String(s.at) });
    return h('tr', { className: 'tto-stack' }, [
      h('td', {}, state.dir === 'out' ? [mine, ' → ', ...other] : [...other, ' → ', mine]),
      h('td', { className: 'tto-num tto-muted', text: Number.isFinite(s.distance) ? fill(t('fields'), { n: s.distance }) : '' }),
      h('td', { className: 'tto-num', text: `${fmt(popOf(v.units, s.units))} ${t('pop')}` }),
      h('td', {}, [unitChips(v.units, s.units)]),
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
        head(fill(t('readAt'), { villages: fmt(view.villages), time: view.time })),
        view.warnings.length ? h('ul', { className: 'tto-warn' }, view.warnings.map((w) => h('li', { text: w }))) : null,
        summaryTable(view),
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
