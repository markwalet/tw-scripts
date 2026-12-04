// package-planner/bootstrap.js — entry point of the Noble Package Planner
// (DESIGN-package-planner.md). Registers with TW, opens the popup and checks the
// preconditions. Each Calculate reads the Production, Buildings and Trader (incoming)
// overviews (what is on the way counts as arrived) — plus, only with a noble target set,
// one academy page (price + stored packages; costs a request, so not otherwise) — runs the
// solver once (the plan is a snapshot) and shows it as cards.

import * as tw from './adapter/tw.js';
import { resolveLang, makeTranslator, fill } from './core/i18n.js';
import { parseWorldConfig, RES } from './core/world-config.js';
import { checkPreconditions } from './core/preconditions.js';
import { loadOverview } from '../shared/load-overview.js';
import { prodEntries } from '../shared/parse-prod.js';
import { buildingsEntries } from './core/parse-buildings.js';
import { loadIncoming } from './core/parse-incoming.js';
import { storableNow } from './core/storable.js';
import { solverInput, totalProduction } from './core/model.js';
import { solve } from './core/solver.js';
import { planView, buildPlanView, balancePlanView } from './core/plan-view.js';
import { settingsStore, solverOptions } from './core/settings.js';
import { parseAcademy, nobleTarget } from './core/noble-target.js';
import { parseAmVillages, parseAmTemplate, templateId } from './core/parse-am.js';
import { parseBuildingInfo } from './core/building-info.js';
import { buildInput } from './core/build-model.js';
import { solveBuild } from './core/build-solver.js';
import { balanceInput } from './core/balance-model.js';
import { solveBalance } from './core/balance-solver.js';
import { createPopup } from './ui/popup.js';
import { createSettingsPanel } from './ui/settings-panel.js';

const t = makeTranslator(resolveLang('auto', tw.market()));

// SCRIPT LIBRARY AUTHOR: the name and contact e-mail TW's ScriptAPI shows for this script.
const AUTHOR = { name: 'markwalet', email: 'scripts@tw-tracker.net' };

tw.register(t('scriptName'), true, AUTHOR.name, AUTHOR.email);

const env = tw.env();
/** @type {ReturnType<typeof parseWorldConfig> | null} */
let config = null;
let busy = false;
/** Saved per world (localStorage); edited in the popup, used by the next Calculate. */
let settings = settingsStore.load(env.world, tw.storage());
const saveSettings = () => settingsStore.save(env.world, settings, tw.storage());

const popup = createPopup({
  t,
  show: tw.showDialog,
  storeUrl: tw.academyStoreUrl(),
  mobile: tw.isMobile(),
  toast: tw.toast,
  onCalculate: (mode) => {
    if (busy) return;
    if (mode !== settings.mode) {
      settings = { ...settings, mode };
      saveSettings();
    }
    calculate();
  },
  getMode: () => settings.mode,
  post: tw.postMarket,
  settingsPanel: createSettingsPanel({
    t,
    get: () => settings,
    save: (next) => { settings = next; saveSettings(); },
  }),
});

/**
 * Wood, clay and iron at home across the villages read (the summary's total line).
 * @param {import('../shared/parse-prod.js').ProdVillage[]} villages
 */
const totalsOf = (villages) => RES.map((k) => villages.reduce((sum, v) => sum + v[k], 0));

/** @param {unknown} err */
function fail(err) {
  console.error('[Noble Package Planner]', err);
  popup.render({ status: 'error' });
}

/**
 * Resolve after the browser painted (the solver may block the page for a second or more).
 * rAF + a timeout lands after the next paint; the 100 ms fallback covers browsers that hold
 * rAF back (a background tab).
 */
const afterPaint = () => new Promise((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; setTimeout(resolve, 0); } };
  requestAnimationFrame(go);
  setTimeout(go, 100);
});

/**
 * Show the refusal when the planner can't work (spec §2). True = refused.
 * @param {boolean | null} gold  null = not known yet / config unreadable
 */
function refused(gold) {
  const pre = checkPreconditions({ premium: env.premium, gold });
  if (pre.ok) return false;
  popup.render({ status: 'refused', reason: pre.reason });
  return true;
}

/**
 * Read the world config and check the preconditions. True = ready to calculate. When it
 * fails (e.g. the config request), the error shows with the Calculate button, which runs
 * this again first.
 */
async function start() {
  config = null;
  popup.render({ status: 'starting' });
  try {
    if (refused(null)) return false; // before any request
    const { xml, cached } = await tw.worldConfigXml();
    const parsed = parseWorldConfig(xml);
    // Only a fresh fetch is stored: re-storing a cache read would renew its day forever.
    if (!cached && !parsed.warnings.length) tw.cacheWorldConfig(xml);
    if (refused(parsed.gold)) return false;
    config = parsed;
    popup.render({ status: 'ready' });
    return true;
  } catch (err) {
    fail(err);
    return false;
  }
}

/** Bumped by every Calculate: totals read for the opening screen must not replace a plan. */
let phase = 0;

/**
 * Estimated production per hour of the villages read, from their mine levels.
 * @param {{ byId: Map<number, import('./core/parse-buildings.js').BuildingsRow> }} buildings
 */
const productionOf = (buildings) => totalProduction([...buildings.byId.values()].map((b) => b.mines), /** @type {NonNullable<typeof config>} */ (config));

/**
 * The opening screen's total resources and production: the Production overview, then the
 * Buildings overview (mine levels), group 0 as every Calculate leaves TW. A convenience:
 * shown only while the popup still waits for a plan button, each line as soon as it is
 * read; a failure shows nothing more.
 */
async function showTotals() {
  const at = phase;
  const still = () => at === phase && !!config;
  try {
    const prod = await loadOverview({ fetchPage: (p) => tw.fetchText(tw.overviewUrl('prod', p)), parse: prodEntries, expected: env.villages, label: 'prod' });
    const totals = totalsOf([...prod.byId.values()]);
    if (!still()) return;
    popup.render({ status: 'ready', totals });
    const buildings = await loadOverview({ fetchPage: (p) => tw.fetchText(tw.overviewUrl('buildings', p)), parse: buildingsEntries, expected: env.villages, label: 'buildings' });
    if (still()) popup.render({ status: 'ready', totals, production: productionOf(buildings) });
  } catch (err) {
    console.warn('[Noble Package Planner] totals:', err);
  }
}

async function calculate() {
  if (busy) return;
  busy = true;
  phase += 1;
  try {
    if (!config && !(await start())) return;
    const cfg = /** @type {NonNullable<typeof config>} */ (config); // set by start()
    popup.render({ status: 'loading' });
    const prodOf = (group = 0) =>
      loadOverview({ fetchPage: (p) => tw.fetchText(tw.overviewUrl('prod', p, group)), parse: prodEntries, expected: group ? null : env.villages, label: 'prod' });
    // A group's members = the rows of its Production overview (null = all). Read BEFORE
    // the group-0 overviews: TW remembers the last group, and must be left on "all"
    // (Request resources only accepts sources from the current group).
    const members = async (/** @type {number} */ g) => (g ? new Set((await prodOf(g)).byId.keys()) : null);
    const { senderGroup, receiverGroup } = settings;
    const senders = await members(senderGroup);
    const receivers = receiverGroup === senderGroup ? senders : await members(receiverGroup);
    const [prod, buildings, incoming] = await Promise.all([
      prodOf(),
      loadOverview({ fetchPage: (p) => tw.fetchText(tw.overviewUrl('buildings', p)), parse: buildingsEntries, expected: env.villages, label: 'buildings' }),
      loadIncoming({ fetchPage: (p) => tw.fetchText(tw.overviewUrl('trader', p)) }),
    ]);
    // The group list for the dropdowns comes with the Production overview (no extra request).
    if (prod.groups?.length) settings = { ...settings, groups: prod.groups };
    saveSettings();
    const villages = [...prod.byId.values()];
    const academyLevels = new Map([...buildings.byId].map(([id, b]) => [id, b.academy]));
    const mineLevels = new Map([...buildings.byId].flatMap(([id, b]) => (b.mines ? [[id, b.mines]] : [])));
    const storable = storableNow(villages, academyLevels, cfg.packageCost, receivers, incoming.byId);

    const warnings = [...cfg.warnings, ...prod.warnings, ...buildings.warnings, ...incoming.warnings];
    if (settings.mode === 'build') {
      await planBuild({ cfg, prod, buildings, incoming, senders, receivers, warnings });
      return;
    }
    if (settings.mode === 'balance') {
      await planBalance({ cfg, prod, buildings, incoming, senders, receivers, warnings });
      return;
    }
    let target = null;
    const x = settings.nobles;
    const academy = x && [...academyLevels].find(([, level]) => level > 0);
    if (academy) {
      const a = parseAcademy(await tw.fetchText(tw.academyUrl(academy[0])));
      if (a) target = { x, stored: a.stored, ...nobleTarget(x, a.price, a.stored) };
      else warnings.push(t('noAcademyPage'));
    }

    popup.render({ status: 'calculating' });
    await afterPaint();
    const input = solverInput({ villages, academyLevels, mineLevels, incoming: incoming.byId, arrivals: incoming.lastArrival, senders, receivers, config: cfg });
    const limits = solverOptions(settings, target?.missing);
    const plan = solve(input.world, { ...input.options, ...limits });
    const view = planView(plan, prod.byId, storable.packages);

    warnings.push(...input.warnings);
    if (storable.notInBuildings) warnings.push(fill(t('notInBuildings'), { n: storable.notInBuildings }));
    popup.render({
      status: 'done',
      plan: view,
      detail: { merchants: plan.merchants, academies: storable.academies, villages: villages.length },
      target,
      warnings,
      transports: plan.transports,
      cost: RES.map((k) => cfg.packageCost[k]),
      limits: { reserve: limits.reserve, keepMerchants: limits.keepMerchants },
      places: prod.byId,
      totals: totalsOf(villages),
      production: productionOf(buildings),
    });
  } catch (err) {
    fail(err);
  } finally {
    busy = false;
  }
}

/**
 * Build mode (§10): read the Account Manager's construction list, the templates its active
 * villages use (one request each) and the building config (cached per world), then plan
 * resources for each village's next steps up to the target.
 * @param {{
 *   cfg: NonNullable<typeof config>,
 *   prod: { byId: Map<number, import('../shared/parse-prod.js').ProdVillage> },
 *   buildings: { byId: Map<number, import('./core/parse-buildings.js').BuildingsRow> },
 *   incoming: { byId: Map<number, [number, number, number]> },
 *   senders: Set<number> | null, receivers: Set<number> | null, warnings: string[],
 * }} input
 */
async function planBuild({ cfg, prod, buildings, incoming, senders, receivers, warnings }) {
  const s = settings;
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

  popup.render({ status: 'calculating' });
  await afterPaint();
  const villages = [...prod.byId.values()];
  const input = buildInput({
    villages, buildings: buildings.byId, am: am.villages, templateIds: am.templates, templates, info: bi.info,
    incoming: incoming.byId, senders, receivers, config: cfg, targetSeconds: s.buildTargetSeconds, now: tw.serverClock(),
  });
  const limits = solverOptions(s);
  const plan = solveBuild(input.world, { ...input.options, ...limits });
  warnings.push(...input.warnings);
  popup.render({
    status: 'done',
    mode: 'build',
    targetSeconds: s.buildTargetSeconds,
    plan: buildPlanView(plan, prod.byId, input.chains),
    detail: { merchants: plan.merchants, managed: plan.targets.length, villages: villages.length },
    target: null,
    warnings,
    transports: plan.transports,
    cost: [0, 0, 0],
    limits: { reserve: limits.reserve, keepMerchants: limits.keepMerchants },
    places: prod.byId,
    totals: totalsOf(villages),
    production: productionOf(buildings),
  });
}

/**
 * Balance mode (§11): no warehouse full before the next run. Needs nothing beyond the
 * overviews every plan reads (production from the Buildings overview's mine levels).
 * @param {Parameters<typeof planBuild>[0]} input
 */
async function planBalance({ cfg, prod, buildings, incoming, senders, receivers, warnings }) {
  const s = settings;
  popup.render({ status: 'calculating' });
  await afterPaint();
  const villages = [...prod.byId.values()];
  const input = balanceInput({ villages, buildings: buildings.byId, incoming: incoming.byId, senders, receivers, config: cfg });
  const limits = solverOptions(s);
  const plan = solveBalance(input.world, { ...input.options, ...limits });
  warnings.push(...input.warnings);
  popup.render({
    status: 'done',
    mode: 'balance',
    targetSeconds: s.balanceSeconds,
    plan: balancePlanView(plan, prod.byId),
    detail: { merchants: plan.merchants, villages: villages.length },
    target: null,
    warnings,
    transports: plan.transports,
    cost: [0, 0, 0],
    limits: { reserve: limits.reserve, keepMerchants: limits.keepMerchants },
    places: prod.byId,
    totals: totalsOf(villages),
    production: productionOf(buildings),
  });
}

busy = true;
start().then((ok) => { if (ok) showTotals(); }).finally(() => { busy = false; });
