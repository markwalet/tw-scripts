// @ts-check
// package-planner/core/build-model.js — build mode's input (DESIGN-package-planner.md §10):
// the overviews, the Account Manager pages and the building config become the build
// solver's villages. Pure.

import { buildChain } from './build-chain.js';
import { templateId } from './parse-am.js';
import { perHour, CLASSIC_BASE_PRODUCTION } from './model.js';

/** @typedef {import('../../shared/parse-prod.js').ProdVillage} ProdVillage */
/** @typedef {import('./parse-buildings.js').BuildingsRow} BuildingsRow */
/** @typedef {import('./parse-am.js').AmVillage} AmVillage */
/** @typedef {import('./parse-am.js').Template} Template */
/** @typedef {import('./build-chain.js').Step} Step */
/** @typedef {import('./build-chain.js').End} End */
/** @typedef {import('./build-solver.js').BuildVillage} BuildVillage */
/** @typedef {[number, number, number]} Res */

/**
 * @param {{
 *   villages: ProdVillage[],
 *   buildings: Map<number, BuildingsRow>,
 *   am: AmVillage[],
 *   templateIds: Map<string, number>,           template name -> id (the dropdown)
 *   templates: Map<number, Template>,           template id -> its steps and farm setting
 *   info: import('./building-info.js').BuildingInfo,
 *   incoming?: Map<number, Res>,
 *   senders?: Set<number> | null,
 *   receivers?: Set<number> | null,
 *   config: { speed: number | null, baseProduction?: number | null },
 *   targetSeconds: number,
 *   now?: number | null,                       server clock, seconds after midnight (the queue's end)
 * }} input
 */
export function buildInput({ villages, buildings, am, templateIds, templates, info, incoming, senders, receivers, config, targetSeconds, now = null }) {
  /** @type {string[]} */
  const warnings = [];
  const speed = config.speed && config.speed > 0 ? config.speed : null;
  if (!speed) warnings.push('config: world speed not found, travel times assume speed 1');
  const base = config.baseProduction && config.baseProduction > 0 ? config.baseProduction : null;
  const managed = new Map(am.filter((a) => a.active && a.template).map((a) => [a.id, a]));
  /** @type {Set<string>} */
  const unknownNames = new Set();
  /** @type {Map<number, { steps: Step[], end: End }>} village id -> its chain (for the cards) */
  const chains = new Map();
  let noBuildings = 0;
  let noPop = 0;
  let queueUnknown = 0;

  const out = villages.map((v) => {
    /** @type {BuildVillage} */
    const sv = { id: v.id, x: v.x, y: v.y, res: [v.wood, v.stone, v.iron], storage: v.storageMax, merchants: v.merchantsAvailable };
    if (senders) sv.sender = senders.has(v.id);
    if (incoming?.has(v.id)) sv.inflight = incoming.get(v.id);
    const a = managed.get(v.id);
    if (!a || (receivers && !receivers.has(v.id))) return sv;
    const id = templateId(a.template, templateIds);
    const template = id == null ? undefined : templates.get(id);
    if (!template) {
      unknownNames.add(a.template);
      return sv;
    }
    const row = buildings.get(v.id);
    if (!row) {
      noBuildings += 1;
      return sv;
    }
    if (!v.pop) noPop += 1;
    const chain = buildChain({ levels: row.levels, queue: row.queue, queueEnd: row.queueEnd, now, pop: v.pop, storage: v.storageMax, template, info, horizonSeconds: targetSeconds });
    if (chain.queueUnknown) queueUnknown += 1;
    chains.set(v.id, { steps: chain.steps, end: chain.end });
    sv.build = { queueSeconds: chain.queueSeconds, steps: chain.steps.map((s) => ({ cost: s.cost, seconds: s.seconds })), end: chain.end };
    if (row.mines) sv.production = /** @type {Res} */ (row.mines.map((l) => perHour(l, base ?? CLASSIC_BASE_PRODUCTION, speed ?? 1)));
    return sv;
  });

  if (unknownNames.size) warnings.push(`account manager: template not found for ${[...unknownNames].map((n) => `"${n}"`).join(', ')}: those villages get nothing`);
  if (noBuildings) warnings.push(`buildings: ${noBuildings} Account Manager villages missing from the Buildings overview`);
  if (queueUnknown) warnings.push(`buildings: build queue end not readable for ${queueUnknown} Account Manager villages, counted as ending now`);
  if (noPop) warnings.push(`prod: no population for ${noPop} Account Manager villages, their farm rule is off`);
  if (!managed.size) warnings.push('account manager: no active villages with a template');
  if (chains.size && !base) warnings.push(`config: base production not found, assumes ${CLASSIC_BASE_PRODUCTION}/hour`);

  return { world: { villages: out }, options: { worldSpeed: speed ?? 1 }, chains, warnings };
}
