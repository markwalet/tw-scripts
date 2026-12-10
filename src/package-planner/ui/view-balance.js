// package-planner/ui/view-balance.js — the Warehouse Balancer's part of the popup
// (DESIGN-package-planner.md §11): its summary (villages that fill up before the next run,
// when every village is full, why some still fill up) and what a card says (full in).

import { h } from '../../shared/dom.js';
import { BALANCE_STRINGS } from '../core/strings-balance.js';
import { fill, plural } from '../core/i18n.js';
import { fmt, hm } from '../core/plan-view.js';
import { RES } from '../core/world-config.js';

/** @typedef {import('./popup.js').ModeView} ModeView */
/** @typedef {ReturnType<typeof import('../core/plan-view.js').balancePlanView>} BalancePlanView */

/** @type {ModeView} */
export const balanceView = {
  strings: BALANCE_STRINGS,
  targetSeconds: 8 * 3600,
  summary(v, sentCount, u) {
    const { t } = u;
    const { summary, cards } = /** @type {BalancePlanView} */ (v.plan);
    const time = hm(v.targetSeconds ?? 8 * 3600);
    /** Seconds until full: h:mm, "never" without production. @param {number} s */
    const until = (s) => (Number.isFinite(s) ? hm(s) : t('never'));
    /** At most 5 village names, then "+n". @param {string[]} names */
    const someNames = (names) => names.slice(0, 5).join(', ') + (names.length > 5 ? ` +${names.length - 5}` : '');
    const account = h('span', { className: 'pp-muted', title: t('accountFullTitle') }, [
      `${t('accountFull')} `,
      ...RES.flatMap((k, i) => [h('span', { className: 'pp-res', title: t(k) }, [h('span', { className: `icon header ${k}` }), until(summary.accountSeconds[i])]), ' ']),
    ]);
    return [
      h('b', { text: summary.atRisk ? plural(t, 'balanceAtRisk', summary.atRisk, { time, fixed: fmt(summary.fixed) }) : fill(t('balanceNone'), { time }) }),
      cards.length ? u.lastArrival(summary.lastArrivalSeconds, sentCount, cards.length) : summary.atRisk ? h('span', { text: t('noBalanceTransports') }) : null,
      ...summary.below.map(([why, names]) => h('span', { className: 'pp-muted', text: plural(t, `balanceWhy${why[0].toUpperCase()}${why.slice(1)}`, names.length, { names: someNames(names) }) })),
      account,
      u.totalLine(v.totals),
      u.productionLine(v.production),
      h('span', { className: 'pp-muted', text: fill(t('balanceDetail'), { villages: v.detail.villages, merchants: fmt(v.detail.merchants) }) }),
    ];
  },
  card(c, chk, u) {
    const { t } = u;
    const b = /** @type {{ before: number, after: number }} */ (/** @type {any} */ (c).balance);
    return {
      badge: Number.isFinite(b.after) ? fill(t('cardBalance'), { after: hm(b.after) }) : t('cardBalanceNever'),
      title: t('cardBalanceTitle'),
      reduced: '',
    };
  },
};
