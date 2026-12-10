// bootstrap.js — entry point. Registers with TW, detects the page, wires modules, starts.
// Mirrors the original's two entry paths: run immediately on the rally/confirm screen, or
// wait via a MutationObserver when an attack window opens from the map (DESIGN.md §1/§4).

import * as tw from './adapter/tw.js';
import { installResync } from './adapter/clock.js';
import { load, save } from './core/settings.js';
import { resolveLang, makeTranslator } from './core/i18n.js';
import { linkArrivalMs } from './core/time-math.js';
import { createSnipeBar } from './ui/snipe-bar.js';
import { createIncomings } from './ui/incomings.js';
import { createSettingsPanel } from './ui/settings-panel.js';
import { createCues } from './ui/cues.js';
import { setTabTitleEnabled, initTabTitle } from './ui/notify.js';

// SCRIPT LIBRARY AUTHOR: the name and contact e-mail TW's ScriptAPI shows for this script
// (the same as the planner's and the Troop Overview's).
const AUTHOR = { name: 'markwalet', email: 'scripts@tw-tracker.net' };

tw.register('Send Timer', true, AUTHOR.name, AUTHOR.email);

let started = false;

const world = tw.world();
const settings = load(world, tw.storage());
const t = makeTranslator(resolveLang(settings.language, tw.market()));

function startScript() {
  if (started) return;
  started = true;

  // The send time is arrival − travel time: without the travel time every number would be
  // wrong by all of it. Say so instead of counting down to the wrong moment.
  if (!(tw.attackDurationMs() > 0)) {
    tw.errorMessage(t('noDuration'));
    return;
  }

  installResync();

  const persist = () => save(world, settings, tw.storage());
  initTabTitle(); // capture original title before the loop starts overwriting it
  setTabTitleEnabled(settings.tabTitle);

  const cues = createCues({ settings });
  const bar = createSnipeBar({ t, settings, cues, onPersist: persist });
  const incomings = createIncomings({ onPick: (arrivalMs) => bar.setArrival(arrivalMs) });

  const settingsPanel = createSettingsPanel({
    t,
    settings,
    onChange: (patch) => {
      // cues holds a live reference to `settings`, so mutating it in place is what makes
      // volume/toggle changes take effect on the next schedule.
      Object.assign(settings, patch);
      if (patch.tabTitle != null) setTabTitleEnabled(patch.tabTitle);
      if (patch.colors) bar.applyColors(settings.colors);
      if (patch.cues) bar.rescheduleCues(); // re-apply master/beep toggles to any pending cues
      // NOTE: patch.language persists but only takes effect on next load — the translator
      // and already-rendered labels aren't rebuilt live (v1 limitation; see DESIGN.md).
      persist();
    },
  });
  bar.handlers.onOpenSettings = () => settingsPanel.open();

  // Mount the panel into TW's arrival block.
  const host = tw.els.arrivalContainer();
  if (host) bar.mount(host);

  // An off-pack / planner link (§11) was clicked on purpose: it wins over `remember` (and
  // is the arrival kept while remember is ticked). Without one, remember's arrival.
  const link = linkArrivalMs(document.referrer, tw.serverOffsetMs());
  if (link != null) bar.setArrival(link);
  else bar.restoreRemembered();

  incomings.init();
}

// Running it again on the same page: the panel is already there, nothing to do.
if (document.querySelector('.tt2-panel')) {
  // already running
} else if (tw.els.arrivalContainer()) {
  // Entry path 1: already on the confirm screen.
  startScript();
} else if (tw.screen() === 'map' && tw.els.dsBody()) {
  // Entry path 2: an attack window opened from the map — watch for the arrival block.
  const observer = new MutationObserver(() => {
    if (tw.els.arrivalContainer()) {
      observer.disconnect();
      startScript();
    }
  });
  observer.observe(/** @type {Node} */ (tw.els.dsBody()), { childList: true, subtree: true });
} else {
  tw.errorMessage(t('wrongPage'));
}
