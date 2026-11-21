// @ts-check
// package-planner/core/building-info.js — the public building config
// (`/interface.php?func=get_building_info`, XML) and the formulas build mode needs
// (DESIGN-package-planner.md §10). Pure.
//
// Verified on enc1 (speed 3.6, HQ 23) against the HQ page, to the second and the unit:
// costs round(base × factor^(L−1)); population per level round(pop × pop_factor^(L−1))
// (a step costs the difference); farm capacity floor(240 × 100^((L−1)/29)) (level 25 10848,
// 29 20476, 30 24000 on real pages); build time below. The config's build_time already
// includes the world speed: never divide again.

import { parseHtml, find, childElements, textOf } from '../../shared/html.js';

/** @typedef {[number, number, number]} Res  wood, stone (clay), iron */
/**
 * @typedef {{
 *   maxLevel: number, cost: Res, costFactor: Res, pop: number, popFactor: number,
 *   buildTime: number, buildTimeFactor: number,
 * }} Building
 * @typedef {Map<string, Building>} BuildingInfo  building key (main, barracks, …) -> config
 */

/**
 * Build-time correction per level (index = level), from lllll llll's resource balancer;
 * reproduces the game's times to the second (§10). Level 1 and 2 are uncorrected.
 */
const TIME_CORRECTION = [1, 1, 1, 0.112292, 0.289555, 0.46113, 0.606372, 0.723059, 0.815935, 0.889947, 0.948408, 0.994718, 1.031, 1.059231, 1.080939, 1.09729, 1.109156, 1.117308, 1.122392, 1.124817, 1.124917, 1.123181, 1.119778, 1.114984, 1.109038, 1.102077, 1.0942, 1.085601, 1.076369, 1.066566, 1.056291];

/** @param {string} xml @returns {{ info: BuildingInfo, warnings: string[] }} */
export function parseBuildingInfo(xml) {
  const config = find(parseHtml(xml), (e) => e.tag === 'config');
  /** @type {BuildingInfo} */
  const info = new Map();
  /** @type {string[]} */
  const warnings = [];
  for (const el of config ? childElements(config) : []) {
    const n = (/** @type {string} */ tag) => {
      const c = childElements(el, tag)[0];
      return c ? parseFloat(textOf(c).trim()) : NaN;
    };
    /** @type {Building} */
    const b = {
      maxLevel: n('max_level'),
      cost: [n('wood'), n('stone'), n('iron')],
      costFactor: [n('wood_factor'), n('stone_factor'), n('iron_factor')],
      pop: n('pop'),
      popFactor: n('pop_factor'),
      buildTime: n('build_time'),
      buildTimeFactor: n('build_time_factor'),
    };
    if ([b.maxLevel, ...b.cost, ...b.costFactor, b.pop, b.popFactor, b.buildTime, b.buildTimeFactor].every(Number.isFinite)) info.set(el.tag, b);
  }
  if (!info.size) warnings.push('building info: not readable, build mode is unavailable');
  return { info, warnings };
}

/** Wood, clay, iron of building level L (the step from L−1 to L). @param {Building} b @param {number} level @returns {Res} */
export const stepCost = (b, level) => /** @type {Res} */ (b.cost.map((c, k) => Math.round(c * b.costFactor[k] ** (level - 1))));

/** Population a building uses at level L (0 at level 0). @param {Building} b @param {number} level */
const popAt = (b, level) => (level <= 0 ? 0 : Math.round(b.pop * b.popFactor ** (level - 1)));

/** Extra population the step to level L needs. @param {Building} b @param {number} level */
export const stepPop = (b, level) => popAt(b, level) - popAt(b, level - 1);

/** Seconds to build level L with headquarters level `hq` (the HQ page's duration). @param {Building} b @param {number} level @param {number} hq */
export const buildSeconds = (b, level, hq) =>
  Math.round(b.buildTime * b.buildTimeFactor ** (level - 1) * 1.05 ** -hq * (TIME_CORRECTION[level] ?? 1));

/** Population a farm of level L holds (240 at level 1, 24000 at 30). @param {number} level */
export const farmCapacity = (level) => Math.floor(240 * 100 ** ((level - 1) / 29) + 1e-6);
