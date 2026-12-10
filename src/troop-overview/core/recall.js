// troop-overview/core/recall.js — recalling support (own troops elsewhere) or sending it
// back (support in your villages) through the game's own form on the troop overview: the
// same request as ticking those stacks there and clicking its button. One click = one
// request, however many stacks it holds (as in the game). Pure: builds the form fields and
// reads the game's answer.

/** @typedef {import('./parse-units.js').Stack} Stack */
/** @typedef {{ action: string, submitName: string, submitLabel: string }} RecallForm */
/**
 * @typedef {{ ok: true } | { ok: false, reason: 'http' | 'game' | 'still' | 'unknown', message?: string }} RecallOutcome
 *   game: the game said why (its error box); still: the answer still lists some of them;
 *   unknown: not the troop overview (e.g. bot protection), check the game
 */

/**
 * The form fields: `units_back[<own village>][]=<stack id>` per stack, then the submit
 * button (as a browser sends it).
 * @param {RecallForm} form @param {Stack[]} stacks @returns {Array<[string, string]>}
 */
export const recallFields = (form, stacks) => [
  ...stacks.map((s) => /** @type {[string, string]} */ ([`units_back[${s.at}][]`, String(s.id)])),
  [form.submitName, form.submitLabel],
];

/**
 * How the request ended. The game answers a processed form with a redirect (as after its
 * own button): done. Without one, read the page it answered with: its error box, or the
 * stacks still listed (by stack id, never by text).
 * @param {{ status: number, redirected?: boolean, html: string }} res @param {Stack[]} stacks @returns {RecallOutcome}
 */
export function recallOutcome({ status, redirected = false, html }, stacks) {
  if (redirected) return { ok: true };
  if (status < 200 || status >= 300) return { ok: false, reason: 'http', message: `HTTP ${status}` };
  const err = /class="error_box[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(html);
  if (err) return { ok: false, reason: 'game', message: err[1].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() };
  if (!html.includes('id="units_table"')) return { ok: false, reason: 'unknown' };
  const listed = new Set([...html.matchAll(/name="units_back\[\d+\]\[\]"[^>]*value="(\d+)"/g)].map((m) => +m[1]));
  return stacks.some((s) => listed.has(s.id)) ? { ok: false, reason: 'still' } : { ok: true };
}
