// package-planner/app.js — what the three planner scripts share (DESIGN-package-planner.md):
// the Noble Package Planner (bootstrap.js), the AM Resource Planner (bootstrap-build.js)
// and the Warehouse Balancer (bootstrap-balance.js). Registers with TW, opens the popup and
// checks the preconditions. Each plan reads the Production, Buildings and Trader (incoming)
// overviews (what is on the way counts as arrived), then hands them to the script's own
// `plan`, which may read more, runs its solver once (the plan is a snapshot) and renders it.
// Each script bundles only its own plan, solver and view.

import * as tw from './adapter/tw.js';
import { resolveLang, makeTranslator } from './core/i18n.js';
import { parseWorldConfig, RES } from './core/world-config.js';
import { checkPreconditions } from './core/preconditions.js';
import { loadOverview } from '../shared/load-overview.js';
import { prodEntries } from '../shared/parse-prod.js';
import { buildingsEntries } from './core/parse-buildings.js';
import { loadIncoming } from './core/parse-incoming.js';
import { totalProduction } from './core/model.js';
import { storeFor } from './core/settings.js';
import { createPopup } from './ui/popup.js';
import { createSettingsPanel } from './ui/settings-panel.js';

/** @typedef {import('./core/settings.js').Mode} Mode */
/** @typedef {import('./core/settings.js').Settings} Settings */
/** @typedef {import('./ui/popup.js').View} View */
/**
 * What every plan has read, for the script's own `plan`.
 * @typedef {{
 *   cfg: ReturnType<typeof parseWorldConfig>,
 *   settings: Settings,
 *   prod: { byId: Map<number, import('../shared/parse-prod.js').ProdVillage> },
 *   buildings: { byId: Map<number, import('./core/parse-buildings.js').BuildingsRow>, first?: { names?: Map<string, string> } },
 *   incoming: Awaited<ReturnType<typeof loadIncoming>>,
 *   senders: Set<number> | null, receivers: Set<number> | null,
 *   warnings: string[],
 *   t: (key: string) => string,
 *   render: (view: View) => void,
 *   afterPaint: () => Promise<void>,
 *   totals: number[], production: number[],
 * }} PlanInput
 */

// SCRIPT LIBRARY AUTHOR: the name and contact e-mail TW's ScriptAPI shows for these scripts.
const AUTHOR = { name: 'markwalet', email: 'scripts@tw-tracker.net' };

/**
 * Start one planner script.
 * @param {{ mode: Mode, modeView: import('./ui/popup.js').ModeView, plan: (input: PlanInput) => Promise<void> }} script
 */
export function runPlanner({ mode, modeView, plan }) {
  const t = makeTranslator(resolveLang('auto', tw.market()), modeView.strings);
  const name = t('scriptName');

  tw.register(name, true, AUTHOR.name, AUTHOR.email);

  const env = tw.env();
  /** @type {ReturnType<typeof parseWorldConfig> | null} */
  let config = null;
  let busy = false;
  /** Saved per world (localStorage), one store per script; edited in the popup, used by the next plan. */
  const store = storeFor(mode, modeView.targetSeconds ?? null);
  let settings = store.load(env.world, tw.storage());
  const saveSettings = () => store.save(env.world, settings, tw.storage());
  const mobile = tw.isMobile();

  const popup = createPopup({
    t,
    show: tw.showDialog,
    storeUrl: tw.academyStoreUrl(),
    mobile,
    tooltips: tw.tooltips,
    mode,
    modeView,
    onCalculate: () => { if (!busy) calculate(); },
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

  /**
   * A read failed: show it with a Retry button. Nothing is read again by itself; Retry runs
   * `again` (what failed) once per click.
   * @param {unknown} err @param {() => void} again
   */
  function fail(err, again) {
    console.error(`[${name}]`, err);
    popup.render({ status: 'error', retry: () => { if (!busy) again(); } });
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
   * Read the world config and check the preconditions. True = ready to calculate; throws
   * when the config can't be read (the caller shows it with Retry).
   */
  async function start() {
    config = null;
    popup.render({ status: 'starting' });
    if (refused(null)) return false; // before any request
    const { xml, cached } = await tw.worldConfigXml();
    const parsed = parseWorldConfig(xml);
    // Only a fresh fetch is stored: re-storing a cache read would renew its day forever.
    if (!cached && !parsed.warnings.length) tw.cacheWorldConfig(xml);
    // Coin worlds have no packages: only the Noble Package Planner refuses them.
    if (refused(mode === 'packages' ? parsed.gold : null)) return false;
    config = parsed;
    popup.render({ status: 'ready' });
    return true;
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
      console.warn(`[${name}] totals:`, err);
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

      const warnings = [...cfg.warnings, ...prod.warnings, ...buildings.warnings, ...incoming.warnings];
      await plan({
        cfg, settings, prod, buildings, incoming, senders, receivers, warnings, t,
        render: popup.render, afterPaint, totals: totalsOf(villages), production: productionOf(buildings),
      });
    } catch (err) {
      fail(err, calculate);
    } finally {
      busy = false;
    }
  }

  /** Opening the popup: the world config, then the opening screen's totals. */
  function open() {
    busy = true;
    start()
      .then((ok) => { if (ok) showTotals(); }, (err) => fail(err, open))
      .finally(() => { busy = false; });
  }

  open();
}
