// package-planner/bootstrap.js — entry point of the Noble Package Planner
// (DESIGN-package-planner.md): plans transports so academy villages can store as many
// complete noble packages as possible. On top of what every planner reads (app.js), only
// with a noble target set: one academy page (price + stored packages; costs a request, so
// not otherwise).

import * as tw from './adapter/tw.js';
import { runPlanner } from './app.js';
import { fill } from './core/i18n.js';
import { RES } from './core/world-config.js';
import { storableNow } from './core/storable.js';
import { solverInput } from './core/model.js';
import { solve } from './core/solver.js';
import { planView } from './core/plan-view.js';
import { solverOptions } from './core/settings.js';
import { parseAcademy, nobleTarget } from './core/noble-target.js';
import { packagesView } from './ui/view-packages.js';

runPlanner({
  mode: 'packages',
  modeView: packagesView,
  async plan({ cfg, settings, prod, buildings, incoming, senders, receivers, warnings, t, render, afterPaint, totals, production }) {
    const villages = [...prod.byId.values()];
    const academyLevels = new Map([...buildings.byId].map(([id, b]) => [id, b.academy]));
    const mineLevels = new Map([...buildings.byId].flatMap(([id, b]) => (b.mines ? [[id, b.mines]] : [])));
    const storable = storableNow(villages, academyLevels, cfg.packageCost, receivers, incoming.byId);
    let target = null;
    const x = settings.nobles;
    const academy = x && [...academyLevels].find(([, level]) => level > 0);
    if (academy) {
      const a = parseAcademy(await tw.fetchText(tw.academyUrl(academy[0])));
      if (a) target = { x, stored: a.stored, ...nobleTarget(x, a.price, a.stored) };
      else warnings.push(t('noAcademyPage'));
    }

    render({ status: 'calculating' });
    await afterPaint();
    const input = solverInput({ villages, academyLevels, mineLevels, incoming: incoming.byId, arrivals: incoming.lastArrival, senders, receivers, config: cfg });
    const limits = solverOptions(settings, target?.missing);
    const plan = solve(input.world, { ...input.options, ...limits });
    const view = planView(plan, prod.byId, storable.packages);

    warnings.push(...input.warnings);
    if (storable.notInBuildings) warnings.push(fill(t('notInBuildings'), { n: storable.notInBuildings }));
    render({
      status: 'done',
      plan: view,
      detail: { merchants: plan.merchants, academies: storable.academies, villages: villages.length },
      target,
      warnings,
      transports: plan.transports,
      cost: RES.map((k) => cfg.packageCost[k]),
      limits: { reserve: limits.reserve, keepMerchants: limits.keepMerchants },
      places: prod.byId,
      totals,
      production,
    });
  },
});
