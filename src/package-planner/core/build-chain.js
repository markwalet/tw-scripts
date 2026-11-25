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
// warehouse at its maximum holds, or a building the world config doesn't know.
// The warehouse rule (as the AM does, like the farm): a step costing more than the
// warehouse holds gets warehouse upgrades first, until it fits. Queued and planned
// warehouse levels raise what it holds for the steps after them.

import { stepCost, stepPop, buildSeconds, farmCapacity, storageCapacity } from './building-info.js';

/** @typedef {import('./building-info.js').BuildingInfo} BuildingInfo */
/** @typedef {import('./building-info.js').Res} Res */
/** @typedef {import('./parse-am.js').Template} Template */
/** @typedef {{ building: string, level: number, cost: Res, seconds: number }} Step */
/** @typedef {'horizon' | 'done' | 'farm' | 'storage' | 'unknown'} End */

/**
 * @param {{
 *   levels: Record<string, number>,          current levels (Buildings overview, queue not included)
 *   queue: string[],                         steps already in the build queue, in order
 *   queueEnd?: number | null,                clock time the queue ends (tooltip), seconds after midnight
 *   now?: number | null,                     server clock now, seconds after midnight
 *   pop: { used: number, max: number } | null | undefined,   population (Production overview)
 *   storage: number,                         warehouse capacity
 *   template: Template,
 *   info: BuildingInfo,
 *   horizonSeconds: number,                  stop once queue + steps reach this
 * }} v
 * @returns {{ queueSeconds: number, queueUnknown: boolean, steps: Step[], end: End }}
 *   queueUnknown: a queue whose end time couldn't be read (counted as ending now)
 */
export function buildChain({ levels, queue, queueEnd = null, now = null, pop, storage, template, info, horizonSeconds }) {
  /** @type {Record<string, number>} */
  const lv = { ...levels };
  const hq = () => lv.main ?? 1;
  // What's left of the queue: its end clock time minus now. The computed full time of the
  // queued steps is only an upper bound (the first step is partly done): it tells "13:09"
  // today from tomorrow. Unreadable: the queue counts as ending now — the village then gets
  // too much rather than nothing (§10).
  let full = 0;
  for (const b of queue) {
    const bi = info.get(b);
    const level = (lv[b] ?? 0) + 1;
    if (bi) full += buildSeconds(bi, level, hq());
    lv[b] = level;
    if (b === 'storage') storage = Math.max(storage, storageCapacity(level));
  }
  let queueSeconds = 0;
  const queueUnknown = queue.length > 0 && (queueEnd == null || now == null);
  if (queue.length && !queueUnknown) {
    queueSeconds = (((/** @type {number} */ (queueEnd) - /** @type {number} */ (now)) % 86400) + 86400) % 86400;
    // Past the upper bound = it ends this minute (the tooltip has whole minutes): "11:44"
    // at 11:44:10 is seconds away, not tomorrow.
    if (queueSeconds > full + 60) queueSeconds = 0;
    while (queueSeconds + 86400 <= full) queueSeconds += 86400;
  }
  /** @type {Step[]} */
  const steps = [];
  let covered = queueSeconds;
  let used = pop?.used ?? 0;
  let max = pop?.max ?? 0;
  const farm = info.get('farm');

  const warehouse = info.get('storage');

  /** Add the step to `level` of `b`; false when it doesn't fit the warehouse. @param {string} b @param {import('./building-info.js').Building} bi @param {number} level */
  const add = (b, bi, level) => {
    const cost = stepCost(bi, level);
    if (cost.some((c) => c > storage)) return false;
    const seconds = buildSeconds(bi, level, hq());
    steps.push({ building: b, level, cost, seconds });
    covered += seconds;
    used += stepPop(bi, level);
    lv[b] = level;
    if (b === 'storage') storage = Math.max(storage, storageCapacity(level));
    return true;
  };

  /**
   * Warehouse rule: upgrade the warehouse until a step costing `cost` fits. null = it fits
   * now; else why the chain ends (warehouse at its maximum, or the horizon reached).
   * @param {Res} cost @returns {End | null}
   */
  const roomFor = (cost) => {
    while (cost.some((c) => c > storage)) {
      if (!warehouse || (lv.storage ?? 0) >= warehouse.maxLevel) return 'storage';
      if (!add('storage', warehouse, (lv.storage ?? 0) + 1)) return 'storage';
      if (covered >= horizonSeconds) return 'horizon';
    }
    return null;
  };

  /** @param {End} end */
  const done = (end) => ({ queueSeconds, queueUnknown, steps, end });
  if (covered >= horizonSeconds) return done('horizon');
  for (const row of template.steps) {
    const bi = info.get(row.building);
    if (!bi) return done('unknown');
    while ((lv[row.building] ?? 0) < Math.min(row.level, bi.maxLevel)) {
      const level = (lv[row.building] ?? 0) + 1;
      const need = stepPop(bi, level);
      // Farm rule, only with the population known (a village without it builds on).
      if (pop && farm && row.building !== 'farm') {
        const low = () => template.farm.on && max - used < (template.farm.pct / 100) * max;
        while ((low() || need > max - used) && (lv.farm ?? 0) < farm.maxLevel) {
          const f = (lv.farm ?? 0) + 1;
          const room = roomFor(stepCost(farm, f));
          if (room) return done(room);
          if (!add('farm', farm, f)) return done('storage');
          max += farmCapacity(f) - farmCapacity(f - 1);
          if (covered >= horizonSeconds) return done('horizon');
        }
        if (need > max - used) return done('farm');
      }
      const room = row.building === 'storage' ? null : roomFor(stepCost(bi, level));
      if (room) return done(room);
      if (!add(row.building, bi, level)) return done('storage');
      if (row.building === 'farm') max += farmCapacity(level) - farmCapacity(level - 1);
      if (covered >= horizonSeconds) return done('horizon');
    }
  }
  return done('done');
}
