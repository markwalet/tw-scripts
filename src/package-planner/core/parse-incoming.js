// package-planner/core/parse-incoming.js — Trader overview, incoming
// (overview_villages&mode=trader&type=inc) -> the transports on the way and what they
// carry. Pure. In-flight resources count as present at the target (spec §4).
//
// Verified on a real enc1 page: one <tr> per transport in table#trades_table; the target
// is the LAST info_village link of the row (the origin comes first; the sender is an
// info_player link); each carried resource is an element with class wood/stone/iron, in
// one of two layouts (both seen on enc1, same page): an empty icon (`span.icon.header iron`)
// whose wrapper holds the amount ("1.000"), or the amount inside it (`span.res wood`
// "3.000", siblings in one cell: never read the cell, that joins "3.000 1.000" into
// 30001000; live 2026-12-06). A resource that is not carried is absent. No incoming
// merchants = no #trades_table. Never reads text labels.

import { parseHtml, find, findAll, textOf, hasClass, intOf, is } from '../../shared/html.js';
import { pageNumbers } from '../../shared/overview.js';
import { RES } from './world-config.js';

/** @typedef {[number, number, number]} Res */
/** @typedef {import('../../shared/html.js').El} El */

const VILLAGE_LINK = /[?&]screen=info_village\b.*?[?&]id=(\d+)/;
const COUNTDOWN = /^(\d+):(\d\d):(\d\d)$/;

/**
 * A transport's identity across pages: its `cancel[]` checkbox value (TW's transport id);
 * without one, the row's content minus the ticking "arrives in" countdown.
 * @param {El} tr @param {number} to @param {Res} res
 */
function transportKey(tr, to, res) {
  const id = find(tr, (e) => e.tag === 'input' && e.attrs.name === 'cancel[]' && !!e.attrs.value)?.attrs.value;
  return id ? `#${id}` : `${to}|${res}|${textOf(tr).replace(/\b\d+:\d\d:\d\d\b/g, '').replace(/\s+/g, ' ').trim()}`;
}

/** @param {string} html */
export function parseIncoming(html) {
  const root = parseHtml(html);
  /** @type {{ key: string, to: number, res: Res, seconds: number }[]} */
  const transports = [];
  /** @type {string[]} */
  const warnings = [];
  const pages = pageNumbers(root);
  const table = find(root, is({ tag: 'table', id: 'trades_table' }));
  if (!table) return { transports, pages, warnings, total: null };
  // The header row's number cell: how many transports there are (enc1: 237 over 10 pages).
  const head = find(table, is({ tag: 'tr' }));
  const count = head ? findAll(head, (e) => e.tag === 'th').map((th) => textOf(th).trim()).find((x) => /^\d+$/.test(x)) : undefined;
  const total = count ? +count : null;

  const villageLink = (/** @type {El} */ e) => e.tag === 'a' && VILLAGE_LINK.test(e.attrs.href || '');
  const rows = findAll(table, (el) => el.tag === 'tr' && !!find(el, villageLink));
  let skipped = 0;
  for (const tr of rows) {
    const links = findAll(tr, villageLink);
    const to = parseInt(VILLAGE_LINK.exec(links[links.length - 1].attrs.href)[1], 10);
    /** @type {Res} */
    const res = RES.map((k) => {
      const el = find(tr, (e) => hasClass(e, k));
      if (!el) return 0;
      // The amount inside the element itself, else (an icon) in its wrapper.
      return /\d/.test(textOf(el)) ? intOf(textOf(el)) : intOf(textOf(el.parent || el));
    });
    if (res.some((n) => !Number.isFinite(n))) {
      skipped += 1;
      continue;
    }
    // "Arrives in": the cell that is only h:mm:ss (the arrival clock is "today at 17:31").
    const left = findAll(tr, (e) => e.tag === 'td').map((td) => COUNTDOWN.exec(textOf(td).trim())).find(Boolean);
    const seconds = left ? +left[1] * 3600 + +left[2] * 60 + +left[3] : 0;
    transports.push({ key: transportKey(tr, to, res), to, res, seconds });
  }
  if (skipped) warnings.push(`trader: ${skipped} of ${rows.length} rows skipped (amount not readable)`);
  return { transports, pages, warnings, total, rows: rows.length };
}

/**
 * Everything on the way, summed per target village. Asks for page=-1 ("all"); when the
 * list links pages, reads those too. The first answer always counts: when TW ignored
 * page=-1 it is the current page, which the nav shows unlinked. Rows seen on more than one
 * page (TW honoured page=-1 and still links the pages) count once, by transport key.
 * The pages are skipped when the answer is the whole list: "all" is current (page 0 is a
 * link, so no numbered page is) and it holds as many rows as the header counts (enc1
 * 2026-12-10: 237 rows, 10 linked pages read again for nothing).
 * The caller's fetchPage goes through the throttled queue.
 * @param {{ fetchPage: (page: number) => Promise<string> }} opts
 */
export async function loadIncoming({ fetchPage }) {
  const first = parseIncoming(await fetchPage(-1));
  const parsed = [first];
  const whole = first.pages.includes(0) && first.total != null && (first.rows ?? 0) >= first.total;
  if (!whole) for (const p of first.pages) parsed.push(parseIncoming(await fetchPage(p)));
  /** @type {Map<number, Res>} */
  const byId = new Map();
  /** @type {Map<number, number>} village id -> seconds until the last of it arrives */
  const lastArrival = new Map();
  const seen = new Set();
  for (const { key, to, res, seconds } of parsed.flatMap((x) => x.transports)) {
    if (seen.has(key)) continue;
    seen.add(key);
    const sum = byId.get(to) || [0, 0, 0];
    byId.set(to, /** @type {Res} */ (sum.map((n, k) => n + res[k])));
    lastArrival.set(to, Math.max(lastArrival.get(to) || 0, seconds));
  }
  return {
    byId,
    lastArrival,
    warnings: [...new Set(parsed.flatMap((x) => x.warnings))],
  };
}
