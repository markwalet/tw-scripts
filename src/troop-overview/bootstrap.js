// troop-overview/bootstrap.js — entry point of the Troop Overview. Runs on any page:
// reads the premium troop overview (combined, own support elsewhere, support in own
// villages) and the returning commands; GETs through the throttled queue and shows where the troops are. Recall /
// send back only on a click: one request per click, the game's own form.

import * as tw from './adapter/tw.js';
import { resolveLang, makeTranslator } from './core/i18n.js';
import { loadOverview } from '../shared/load-overview.js';
import { parseCombined, parseSupport } from './core/parse-units.js';
import { summary, popOf, farmSpace } from './core/troops.js';
import { prodEntries } from '../shared/parse-prod.js';
import { recallFields, recallOutcome } from './core/recall.js';
import { loadCommands, sumCommands } from './core/parse-commands.js';
import { createPopup } from './ui/popup.js';
import { copyText } from '../shared/dom.js';

const t = makeTranslator(resolveLang('auto', tw.market()));

// SCRIPT LIBRARY AUTHOR: the name and contact e-mail TW's ScriptAPI shows for this script.
const AUTHOR = { name: 'markwalet', email: 'scripts@tw-tracker.net' };

tw.register(t('scriptName'), true, AUTHOR.name, AUTHOR.email);

const env = tw.env();
let busy = false;

const popup = createPopup({
  t,
  show: tw.showDialog,
  mobile: tw.isMobile(),
  infoUrl: tw.infoUrl,
  ownVillageUrl: tw.ownVillageUrl,
  toast: tw.toast,
  errorToast: tw.errorToast,
  onRefresh: () => load(),
  // One click = one request: the game's own form, with every stack the click covers.
  recall: (form, stacks) => tw.postForm(form.action, recallFields(form, stacks)).then((res) => recallOutcome(res, stacks)),
  copy: copyText,
});

/** @param {'complete' | 'away_detail' | 'support_detail'} type @param {typeof parseCombined | typeof parseSupport} parse */
const read = (type, parse) =>
  // The account's village count only holds for "all"; a group's count comes from its page.
  loadOverview({ fetchPage: (p) => tw.fetchText(tw.unitsUrl(type, p)), parse: /** @type {any} */ (parse), expected: env.group ? null : env.villages, label: type });

async function load() {
  if (busy) return;
  busy = true;
  popup.render({ status: 'loading' });
  try {
    const [prod, out, inn, combined, back] = await Promise.all([
      loadOverview({ fetchPage: (p) => tw.fetchText(tw.prodUrl(p)), parse: prodEntries, expected: env.group ? null : env.villages, label: 'prod' }),
      read('away_detail', parseSupport), read('support_detail', parseSupport), read('complete', parseCombined),
      loadCommands({ fetchPage: (p) => tw.fetchText(tw.commandsUrl('return', p)) }),
    ]);
    const units = /** @type {import('./core/parse-units.js').Unit[]} */ (combined.first.units);
    const villages = /** @type {Array<import('./core/parse-units.js').Place & import('./core/parse-units.js').VillageTroops>} */ ([...combined.byId.values()]);
    const stacksOf = (/** @type {typeof out} */ r) => [...r.byId.values()].flatMap((e) => /** @type {any} */ (e).stacks);
    const warnings = [...prod.warnings, ...out.warnings, ...inn.warnings, ...combined.warnings, ...back.warnings];
    const returning = sumCommands(back.commands, back.units, units);
    // One unit order everywhere (the three pages share it; say so if TW ever differs).
    const keys = (/** @type {any} */ r) => r.first.units.map((/** @type {{ key: string }} */ u) => u.key).join();
    if (keys(out) !== keys(combined) || keys(inn) !== keys(combined)) warnings.push('unit columns differ between the troop overview pages');
    const now = new Date();
    const sent = stacksOf(out);
    const received = stacksOf(inn);
    popup.render({
      status: 'done',
      units,
      summary: summary(units, villages, sent, received, returning.all),
      returningTypes: Object.entries(returning.byType).map(([type, c]) => /** @type {[string, number]} */ ([type, popOf(units, c)])).sort((a, b) => b[1] - a[1]),
      out: sent,
      in: received,
      forms: { out: /** @type {any} */ (out.first).form ?? null, in: /** @type {any} */ (inn.first).form ?? null },
      farm: farmSpace([...prod.byId.values()]),
      group: env.group ? (prod.groups?.find(([id]) => id === env.group)?.[1] ?? String(env.group)) : null,
      own: new Map(villages.map((v) => [v.id, { id: v.id, name: v.name, x: v.x, y: v.y }])),
      villages: villages.length,
      time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      warnings,
    });
  } catch (err) {
    console.error('[Troop Overview]', err);
    popup.render({ status: 'error' });
  } finally {
    busy = false;
  }
}

if (!env.premium) popup.render({ status: 'refused', reason: t('noPremium') });
else load();
