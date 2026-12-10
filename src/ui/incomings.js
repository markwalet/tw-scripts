// ui/incomings.js — reuse TW's native commands table, append a "Send in" column, and
// wire click-to-fill. Reads values by data-endtime (NOT translated headers), so it is
// language-independent (DESIGN.md §5).
//
// Checked on a live enc1 page (2026-12-10): a row is | command | arrival "today at
// 13:12:53:<span class="grey small">410</span>" | <span class="widget-command-timer"
// data-endtime="1796908373"> |, so the ms sits in a DIFFERENT cell from data-endtime.
// The table holds no inputs. It goes right after the attack form, never inside it.

import * as tw from '../adapter/tw.js';
import { now } from '../adapter/clock.js';
import { injectStyle } from '../shared/dom.js';
import { formatDuration } from '../core/time-math.js';
import { Renderer } from './renderer.js';
import { makeTranslator, resolveLang } from '../core/i18n.js';
import { commandArrivals, sendCellEndtimeSecs } from '../core/incomings-parse.js';

/**
 * @param {{ onPick: (arrivalMs: number) => void }} deps
 */
export function createIncomings({ onPick }) {
  // The "Send in" header label follows the game's own language via market auto-detect
  // (DESIGN.md §9). Note: createIncomings only receives `onPick` from
  // bootstrap.js, so the user's explicit language override (settings.language) isn't
  // threaded in here — this always resolves via 'auto'. A deliberate, minor simplification;
  // revisit by passing `t` in if per-user override for this one label ever matters.
  const t = makeTranslator(resolveLang('auto', tw.market()));

  /** Target village id from the confirm form's village anchor (`…info_village&id=9574`). */
  function targetId() {
    const a = tw.els.commandForm()?.querySelector('.village_anchor a');
    const href = a?.getAttribute('href');
    return href ? new URL(href, location.href).searchParams.get('id') || '' : '';
  }

  /**
   * Append a "Send in" header cell, once. TW's info_village response has no <thead> — the
   * header is just the first <tr> in the table (mirrors the original's
   * `commandsTable.find('tr:first').append('<th>Send in</th>')`, timetool.js ~line 208).
   * @param {Element} container
   */
  function appendHeaderCell(container) {
    const headerRow = container.querySelector('tr');
    if (!headerRow) return;
    const th = document.createElement('th');
    th.className = 'tt2-send-header';
    th.textContent = t('sendIn');
    headerRow.appendChild(th);
  }

  async function init() {
    const id = targetId();
    if (!id) return;
    const url = `${tw.linkBasePure()}info_village&id=${id}`;

    let html;
    try {
      html = await tw.fetchText(url); // one read-only GET, through the 200 ms queue
    } catch (err) {
      console.error('[Send Timer] incomings fetch failed', err);
      return;
    }

    const doc = new DOMParser().parseFromString(html, 'text/html');
    // Every table the village page has (own commands, incoming attacks, …), in its order.
    const containers = tw.els.commandsContainers(doc);
    const rows = tw.els.commandRows(doc);
    if (!containers.length || !rows.length) return;
    // Arrivals are read in core/ (unit-tested against a saved enc1 page), row for row.
    const arrivals = commandArrivals(html);
    if (arrivals.length !== rows.length) {
      console.warn('[Send Timer] command rows read differently', arrivals.length, rows.length);
      return;
    }

    const durationMs = tw.attackDurationMs();
    injectStyle('tt2-incomings-style', INCOMINGS_CSS);

    for (const container of containers) appendHeaderCell(container);
    /** @type {{ cell: HTMLElement, sendMs: number }[]} */
    const cells = [];
    rows.forEach((row, i) => {
      const arrival = arrivals[i];
      if (arrival == null) return;
      const sendEndtime = sendCellEndtimeSecs(arrival, durationMs);
      const cell = document.createElement('td');
      cell.className = 'tt2-send-cell';
      Renderer.styleIncomingSendCell(cell, { sendEndtime });
      row.appendChild(cell);
      cells.push({ cell, sendMs: sendEndtime * 1000 });
      // Click-to-fill: precise, no string parsing (DESIGN.md §5's "most-used path").
      row.classList.add('tt2-pickable');
      row.addEventListener('click', () => {
        for (const r of rows) r.classList.remove('tt2-picked');
        row.classList.add('tt2-picked');
        onPick(arrival);
      });
    });

    // "Send in": our own countdown, re-read from the clock every frame like the bar, so a
    // row and the panel never disagree (rows can be ms apart). Text is only written when it
    // changes. Not TW's `timer` spans: TW reloads the page when one of those reaches 0
    // (game.js handleTimerEnd).
    const tick = () => {
      const t0 = now();
      for (const { cell, sendMs } of cells) {
        const late = t0 > sendMs;
        const text = late ? t('tooLate') : formatDuration(sendMs - t0);
        if (cell.textContent !== text) cell.textContent = text;
        cell.classList.toggle('tt2-toolate', late);
      }
      requestAnimationFrame(tick);
    };
    tick();

    // Right after the attack form (where the original showed it), outside it: nothing we
    // add can ever be posted with the attack. appendChild/after across documents adopts
    // the node from the DOMParser document.
    const form = tw.els.commandForm();
    if (form) form.after(...containers);
  }

  return { init };
}

const INCOMINGS_CSS = `
.commands-container th.tt2-send-header{white-space:nowrap;}
.commands-container .tt2-send-cell{font-weight:bold;white-space:nowrap;font-variant-numeric:tabular-nums;}
.commands-container .tt2-send-cell.tt2-toolate{color:#a11;font-weight:normal;}
.commands-container tr.tt2-pickable{cursor:pointer;}
/* TW colours its rows with more specific selectors: the picked row must win. */
.commands-container tr.tt2-picked > td{background:#e2c98a !important;}
`;
