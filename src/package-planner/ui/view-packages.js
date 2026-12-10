// package-planner/ui/view-packages.js — the Noble Package Planner's part of the popup: its
// summary (packages storable after arrival, the noble target, last arrival) and what a
// card says (packages to store). The rest of the popup is shared (ui/popup.js).

import { h } from '../../shared/dom.js';
import { PACKAGE_STRINGS } from '../core/strings-packages.js';
import { fill, plural } from '../core/i18n.js';
import { fmt } from '../core/plan-view.js';

/** @typedef {import('./popup.js').ModeView} ModeView */
/** @typedef {ReturnType<typeof import('../core/plan-view.js').planView>} PlanView */

/** @type {ModeView} */
export const packagesView = {
  strings: PACKAGE_STRINGS,
  summary(v, sentCount, u) {
    const { t } = u;
    const { summary, cards } = /** @type {PlanView} */ (v.plan);
    const g = v.target;
    const headline = [
      h('b', { text: plural(t, 'storableAfter', summary.packages) }),
      summary.storableNow ? fill(t('storableSplit'), { now: fmt(summary.storableNow), added: fmt(summary.fromTransports) }) : '',
      g ? fill(t('storedTotal'), { n: fmt(g.stored + summary.packages) }) : '',
      ' → ',
      u.storeLink(),
    ];
    return [
      g ? h('span', { text: plural(t, 'nobleTarget', g.x, { packages: fmt(g.packages), missing: fmt(g.missing) }) }) : null,
      h('span', {}, headline),
      cards.length ? u.lastArrival(summary.lastArrivalSeconds, sentCount, cards.length) : h('span', { text: t(summary.packages ? 'noTransports' : 'noPackages') }),
      u.totalLine(v.totals),
      u.productionLine(v.production),
      h('span', { className: 'pp-muted', text: fill(t('planDetail'), { ...v.detail, merchants: fmt(v.detail.merchants) }) }),
    ];
  },
  card(c, chk, u) {
    return { badge: plural(u.t, 'cardPackages', c.packages), reduced: chk?.mayShort ? plural(u.t, 'reduced', chk.mayShort) : '' };
  },
};
