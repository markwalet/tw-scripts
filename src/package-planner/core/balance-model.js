// @ts-check
// package-planner/core/balance-model.js — balance mode's input (DESIGN-package-planner.md
// §11): the Production, Buildings and Trader overviews become the balance solver's
// villages, each with its production estimated from its mine levels. Pure.

import { perHour, CLASSIC_BASE_PRODUCTION } from './model.js';

/** @typedef {import('./balance-solver.js').BalanceVillage} BalanceVillage */
/** @typedef {[number, number, number]} Res */

/**
 * @param {{
 *   villages: import('../../shared/parse-prod.js').ProdVillage[],
 *   buildings: Map<number, import('./parse-buildings.js').BuildingsRow>,
 *   incoming?: Map<number, Res>,
 *   senders?: Set<number> | null,
 *   receivers?: Set<number> | null,
 *   config: { speed: number | null, baseProduction?: number | null },
 * }} input
 */
export function balanceInput({ villages, buildings, incoming, senders, receivers, config }) {
  /** @type {string[]} */
  const warnings = [];
  const speed = config.speed && config.speed > 0 ? config.speed : null;
  if (!speed) warnings.push('config: world speed not found, travel times and production assume speed 1');
  const base = config.baseProduction && config.baseProduction > 0 ? config.baseProduction : null;
  if (!base) warnings.push(`config: base production not found, assumes ${CLASSIC_BASE_PRODUCTION}/hour`);
  let noMines = 0;
  const out = villages.map((v) => {
    /** @type {BalanceVillage} */
    const sv = { id: v.id, x: v.x, y: v.y, res: [v.wood, v.stone, v.iron], storage: v.storageMax, merchants: v.merchantsAvailable };
    if (senders) sv.sender = senders.has(v.id);
    if (receivers) sv.receiver = receivers.has(v.id);
    if (incoming?.has(v.id)) sv.inflight = incoming.get(v.id);
    const mines = buildings.get(v.id)?.mines;
    if (mines) sv.production = /** @type {Res} */ (mines.map((l) => perHour(l, base ?? CLASSIC_BASE_PRODUCTION, speed ?? 1)));
    else noMines += 1;
    return sv;
  });
  if (noMines) warnings.push(`buildings: no mine levels for ${noMines} villages, counted as producing nothing`);
  return { world: { villages: out }, options: { worldSpeed: speed ?? 1 }, warnings };
}
