// package-planner/bootstrap-balance.js — entry point of the Warehouse Balancer
// (DESIGN-package-planner.md §11): no warehouse full before the next run. Needs nothing
// beyond what every planner reads (app.js); production comes from the Buildings overview's
// mine levels.

import { runPlanner } from './app.js';
import { balanceInput } from './core/balance-model.js';
import { solveBalance } from './core/balance-solver.js';
import { balancePlanView } from './core/plan-view.js';
import { solverOptions } from './core/settings.js';
import { balanceView } from './ui/view-balance.js';

runPlanner({
  mode: 'balance',
  modeView: balanceView,
  async plan({ cfg, settings: s, prod, buildings, incoming, senders, receivers, warnings, render, afterPaint, totals, production }) {
    render({ status: 'calculating' });
    await afterPaint();
    const villages = [...prod.byId.values()];
    const input = balanceInput({ villages, buildings: buildings.byId, incoming: incoming.byId, senders, receivers, config: cfg });
    const limits = solverOptions(s);
    const plan = solveBalance(input.world, { ...input.options, ...limits, horizonSeconds: /** @type {number} */ (s.targetSeconds) });
    warnings.push(...input.warnings);
    render({
      status: 'done',
      mode: 'balance',
      targetSeconds: /** @type {number} */ (s.targetSeconds),
      plan: balancePlanView(plan, prod.byId),
      detail: { merchants: plan.merchants, villages: villages.length },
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
