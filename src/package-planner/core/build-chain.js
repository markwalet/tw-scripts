// @ts-check
// package-planner/core/build-chain.js — the Account Manager's next build steps for one
// village (DESIGN-package-planner.md §10). Pure.
//
// Walks the village's template from its current levels, after the steps already queued:
// every level below a row's target is one step, in template order. Before each step the
// farm rule applies (the AM builds the farm first when free population is below the
// template's N%, or when the step needs more population than is free). The walk stops at
// the horizon (queue + steps reach it), when the template is done, or at a step the
// village can't take: the farm at its maximum and too small, a step costing more than the
// warehouse holds, or a building the world config doesn't know.

import { stepCost, stepPop, buildSeconds, farmCapacity } from './building-info.js';

/** @typedef {import('./building-info.js').BuildingInfo} BuildingInfo */
/** @typedef {import('./building-info.js').Res} Res */
/** @typedef {import('./parse-am.js').Template} Template */
/** @typedef {{ building: string, level: number, cost: Res, seconds: number }} Step */
/** @typedef {'horizon' | 'done' | 'farm' | 'storage' | 'unknown'} End */

/**
 * @param {{
 *   levels: Record<string, number>,          current levels (Buildings overview, queue not included)
 *   queue: string[],                         steps already in the build queue, in order
 *   pop: { used: number, max: number } | null | undefined,   population (Production overview)
 *   storage: number,                         warehouse capacity
 *   template: Template,
 *   info: BuildingInfo,
 *   horizonSeconds: number,                  stop once queue + steps reach this
 * }} v
 * @returns {{ queueSeconds: number, steps: Step[], end: End }}
 */
export function buildChain({ levels, queue, pop, storage, template, info, horizonSeconds }) {
  /** @type {Record<string, number>} */
  const lv = { ...levels };
  const hq = () => lv.main ?? 1;
  // The queue's remaining time, computed (never parsed from "today at" text): it counts the
  // first step in full, so it overestimates a little — the safe side (§10).
  let queueSeconds = 0;
  for (const b of queue) {
    const bi = info.get(b);
    const level = (lv[b] ?? 0) + 1;
    if (bi) queueSeconds += buildSeconds(bi, level, hq());
    lv[b] = level;
  }
  /** @type {Step[]} */
  const steps = [];
  let covered = queueSeconds;
  let used = pop?.used ?? 0;
  let max = pop?.max ?? 0;
  const farm = info.get('farm');

  /** Add the step to `level` of `b`; false when it doesn't fit the warehouse. @param {string} b @param {import('./building-info.js').Building} bi @param {number} level */
  const add = (b, bi, level) => {
    const cost = stepCost(bi, level);
    if (cost.some((c) => c > storage)) return false;
    const seconds = buildSeconds(bi, level, hq());
    steps.push({ building: b, level, cost, seconds });
    covered += seconds;
    used += stepPop(bi, level);
    lv[b] = level;
    return true;
  };

  if (covered >= horizonSeconds) return { queueSeconds, steps, end: 'horizon' };
  for (const row of template.steps) {
    const bi = info.get(row.building);
    if (!bi) return { queueSeconds, steps, end: 'unknown' };
    while ((lv[row.building] ?? 0) < Math.min(row.level, bi.maxLevel)) {
      const level = (lv[row.building] ?? 0) + 1;
      const need = stepPop(bi, level);
      // Farm rule, only with the population known (a village without it builds on).
      if (pop && farm && row.building !== 'farm') {
        const low = () => template.farm.on && max - used < (template.farm.pct / 100) * max;
        while ((low() || need > max - used) && (lv.farm ?? 0) < farm.maxLevel) {
          const f = (lv.farm ?? 0) + 1;
          if (!add('farm', farm, f)) return { queueSeconds, steps, end: 'storage' };
          max += farmCapacity(f) - farmCapacity(f - 1);
          if (covered >= horizonSeconds) return { queueSeconds, steps, end: 'horizon' };
        }
        if (need > max - used) return { queueSeconds, steps, end: 'farm' };
      }
      if (!add(row.building, bi, level)) return { queueSeconds, steps, end: 'storage' };
      if (row.building === 'farm') max += farmCapacity(level) - farmCapacity(level - 1);
      if (covered >= horizonSeconds) return { queueSeconds, steps, end: 'horizon' };
    }
  }
  return { queueSeconds, steps, end: 'done' };
}
