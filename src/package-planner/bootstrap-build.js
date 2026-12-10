// package-planner/bootstrap-build.js — entry point of the AM Resource Planner
// (DESIGN-package-planner.md §10): resources for the next hour (setting) of building in each
// village the Account Manager develops. On top of what every planner reads (app.js): the
// Account Manager's construction list, the templates its active villages use (one request
// each) and the building config (cached per world).

import * as tw from './adapter/tw.js';
import { runPlanner } from './app.js';
import { fill } from './core/i18n.js';
import { parseAmVillages, parseAmTemplate, templateId } from './core/parse-am.js';
import { parseBuildingInfo } from './core/building-info.js';
import { buildInput } from './core/build-model.js';
import { solveBuild } from './core/build-solver.js';
import { buildPlanView } from './core/plan-view.js';
import { solverOptions } from './core/settings.js';
import { buildView } from './ui/view-build.js';

runPlanner({
  mode: 'build',
  modeView: buildView,
  async plan({ cfg, settings: s, prod, buildings, incoming, senders, receivers, warnings, t, render, afterPaint, totals, production }) {
    const am = parseAmVillages(await tw.fetchText(tw.amVillagesUrl()));
    warnings.push(...am.warnings);
    const { xml, cached } = await tw.buildingInfoXml();
    const bi = parseBuildingInfo(xml);
    if (!cached && !bi.warnings.length) tw.cacheBuildingInfo(xml);
    warnings.push(...bi.warnings);
    /** @type {Set<number>} templates the active villages in the receiver group use */
    const ids = new Set();
    for (const a of am.villages) {
      if (!a.active || !a.template || (receivers && !receivers.has(a.id))) continue;
      const id = templateId(a.template, am.templates);
      if (id != null) ids.add(id);
    }
    /** @type {Map<number, import('./core/parse-am.js').Template>} */
    const templates = new Map();
    for (const id of ids) {
      const tp = parseAmTemplate(await tw.fetchText(tw.amTemplateUrl(id)));
      templates.set(id, tp);
      for (const w of tp.warnings) if (!warnings.includes(w)) warnings.push(w);
    }

    render({ status: 'calculating' });
    await afterPaint();
    const villages = [...prod.byId.values()];
    const input = buildInput({
      villages, buildings: buildings.byId, am: am.villages, templateIds: am.templates, templates, info: bi.info,
      incoming: incoming.byId, senders, receivers, config: cfg, targetSeconds: /** @type {number} */ (s.targetSeconds), now: tw.serverClock(),
    });
    const limits = solverOptions(s);
    const plan = solveBuild(input.world, { ...input.options, ...limits });
    if (input.unknownTemplates.length) warnings.push(fill(t('templateNotFound'), { names: input.unknownTemplates.map((n) => `"${n}"`).join(', ') }));
    warnings.push(...input.warnings);
    render({
      status: 'done',
      mode: 'build',
      targetSeconds: /** @type {number} */ (s.targetSeconds),
      plan: buildPlanView(plan, prod.byId, input.chains, buildings.first?.names),
      detail: { merchants: plan.merchants, managed: plan.targets.length, villages: villages.length },
      target: null,
      warnings,
      transports: plan.transports,
      cost: [0, 0, 0],
      limits: { reserve: limits.reserve, keepMerchants: limits.keepMerchants },
      places: prod.byId,
      totals,
      production,
    });
  },
});
