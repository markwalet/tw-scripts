// package-planner/ui/view-build.js — the AM Resource Planner's part of the popup
// (DESIGN-package-planner.md §10): its summary (villages at the building time, why the
// others are not) and what a card says (building covered before → after, the steps paid).

import { h } from '../../shared/dom.js';
import { BUILD_STRINGS } from '../core/strings-build.js';
import { fill, plural } from '../core/i18n.js';
import { fmt, hm } from '../core/plan-view.js';

/** @typedef {import('./popup.js').ModeView} ModeView */
/** @typedef {ReturnType<typeof import('../core/plan-view.js').buildPlanView>} BuildPlanView */
/** @typedef {import('../core/plan-view.js').CardBuild} CardBuild */

/** @type {ModeView} */
export const buildView = {
  strings: BUILD_STRINGS,
  targetSeconds: 3600,
  summary(v, sentCount, u) {
    const { t } = u;
    const { summary, cards } = /** @type {BuildPlanView} */ (v.plan);
    const time = hm(v.targetSeconds ?? 3600);
    // Nothing to plan for: say why, not "0 of 0 villages".
    if (!summary.managed) return [h('b', { text: t('noManaged') }), u.totalLine(v.totals), u.productionLine(v.production)];
    return [
      h('span', {}, [
        h('b', { text: plural(t, 'buildReached', summary.reached, { total: fmt(summary.managed), time }) }),
        summary.reachedBefore ? fill(t('buildReachedSplit'), { now: fmt(summary.reachedBefore) }) : '',
      ]),
      cards.length ? u.lastArrival(summary.lastArrivalSeconds, sentCount, cards.length) : h('span', { text: t(summary.reached ? 'noBuildTransports' : 'noBuildSteps') }),
      ...summary.below.map(([why, n]) => h('span', { className: 'pp-muted', text: plural(t, `why${why[0].toUpperCase()}${why.slice(1)}`, n, { time }) })),
      u.totalLine(v.totals),
      u.productionLine(v.production),
      h('span', { className: 'pp-muted', text: fill(t('buildDetail'), { managed: fmt(summary.managed), villages: v.detail.villages, merchants: fmt(v.detail.merchants) }) }),
    ];
  },
  card(c, chk, u) {
    const { t } = u;
    const b = /** @type {CardBuild} */ (/** @type {any} */ (c).build);
    /** A building's name ("Farm 30"): the game's own, else ours, else the key. @param {CardBuild['steps'][number]} s */
    const stepName = (s) => {
      const name = s.name || t(`b_${s.building}`);
      return `${name === `b_${s.building}` ? s.building : name} ${s.level}`;
    };
    return {
      badge: fill(t('cardBuild'), { before: hm(b.before), after: hm(b.after) }),
      reduced: chk?.short.length ? t('reducedBuild') : '',
      // The steps the card's transports pay for, at most 4 named.
      extra: b.steps.length
        ? fill(t('cardSteps'), { steps: b.steps.slice(0, 4).map(stepName).join(', ') + (b.steps.length > 4 ? ` +${b.steps.length - 4}` : '') })
        : '',
    };
  },
};
