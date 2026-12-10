// @ts-check
// package-planner/core/plan-view.js — a solver plan -> what the popup shows (layout B,
// DESIGN-package-planner.md §1): the summary line and one card per target. Pure.

/** @typedef {import('./solver.js').Plan} Plan */
/** @typedef {{ name: string, x: number, y: number }} Place */
/**
 * @typedef {{
 *   id: number, name: string, x: number, y: number, packages: number,
 *   res: { wood: number, stone: number, iron: number }, sources: number, merchants: number,
 *   lastArrivalSeconds: number, farthest: { id: number } & Place,
 * }} Card
 */

/**
 * @typedef {{ before: number, after: number, steps: { building: string, level: number, name?: string }[] }} CardBuild
 *   build mode: covered seconds before/after, and the steps these transports pay for (`name`:
 *   the game's own, from the Buildings overview's headers)
 */

/** @param {number} n */
const pad = (n) => String(n).padStart(2, '0');

/** Seconds -> "h:mm:ss", as the market page shows a duration. @param {number} s */
export const hms = (s) => `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(Math.floor(s) % 60)}`;

/** Seconds -> "h:mm" (seconds cut off, so it reads like the game's h:mm:ss). @param {number} s */
export const hm = (s) => hms(s).slice(0, -3);

/** "33140" -> "33.140", the way TW prints numbers. @param {number} n */
export const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * @param {Plan} plan
 * @param {Map<number, Place>} places  village id -> name + coords
 * @param {number} [storableNow]  packages the academies can store without new transports
 *   (held + on the way; the solver total includes them)
 * @returns {{ summary: { packages: number, storableNow: number, fromTransports: number,
 *   lastArrivalSeconds: number, cards: number, sent: number }, cards: Card[] }}
 */
export function planView(plan, places, storableNow = 0) {
  const place = (/** @type {number} */ id) => places.get(id) ?? { name: `#${id}`, x: 0, y: 0 };
  const packages = new Map(plan.perAcademy.map((p) => [p.id, p.packages]));
  /** @type {Map<number, Card>} */
  const cards = new Map();
  for (const t of plan.transports) {
    let card = cards.get(t.to);
    if (!card) {
      const { name, x, y } = place(t.to);
      card = {
        id: t.to, name, x, y, packages: packages.get(t.to) ?? 0,
        res: { wood: 0, stone: 0, iron: 0 }, sources: 0, merchants: 0,
        lastArrivalSeconds: -1, farthest: { id: t.from, ...place(t.from) },
      };
      cards.set(t.to, card);
    }
    card.res.wood += t.res[0];
    card.res.stone += t.res[1];
    card.res.iron += t.res[2];
    card.sources += 1;
    card.merchants += t.merchants;
    if (t.seconds > card.lastArrivalSeconds) {
      card.lastArrivalSeconds = t.seconds;
      const { name, x, y } = place(t.from);
      card.farthest = { id: t.from, name, x, y };
    }
  }
  const list = [...cards.values()].sort((a, b) => a.lastArrivalSeconds - b.lastArrivalSeconds || a.id - b.id);
  // A noble target caps the plan, possibly below what is storable already: never split
  // off more than the total.
  const already = Math.min(storableNow, plan.packages);
  return {
    summary: {
      packages: plan.packages,
      storableNow: already,
      fromTransports: plan.packages - already,
      lastArrivalSeconds: list.reduce((m, c) => Math.max(m, c.lastArrivalSeconds), 0),
      cards: list.length,
      sent: 0,
    },
    cards: list,
  };
}

/**
 * Build mode (§10): the same cards (one per village that receives), each with its covered
 * time before/after and the steps the transports pay for; the summary counts the Account
 * Manager villages at the target.
 * @param {import('./build-solver.js').BuildPlan} plan
 * @param {Map<number, Place>} places
 * @param {Map<number, { steps: { building: string, level: number }[] }>} chains  village id -> its build steps
 * @param {Map<string, string | undefined>} [names]  building key -> the game's name
 */
export function buildPlanView(plan, places, chains, names = new Map()) {
  const { cards } = planView({ packages: 0, perAcademy: [], transports: plan.transports, merchants: plan.merchants, longestSeconds: plan.longestSeconds, resourceHours: plan.resourceHours }, places);
  const byId = new Map(plan.targets.map((p) => [p.id, p]));
  /** @type {(Card & { build: CardBuild })[]} */
  const list = cards.map((c) => {
    const p = byId.get(c.id);
    const steps = (chains.get(c.id)?.steps ?? []).slice(p?.free ?? 0, p?.steps ?? 0).map(({ building, level }) => ({ building, level, name: names.get(building) }));
    return { ...c, build: { before: p?.before ?? 0, after: p?.after ?? 0, steps } };
  });
  /** Villages below the target per reason, most actionable first; reasons without villages left out. */
  const whys = /** @type {const} */ (['short', 'storage', 'farm', 'done', 'unknown']);
  const below = whys.map((why) => /** @type {[typeof why, number]} */ ([why, plan.targets.filter((p) => p.why === why).length])).filter(([, n]) => n > 0);
  return {
    summary: {
      reached: plan.reached,
      reachedBefore: plan.reachedBefore,
      managed: plan.targets.length,
      below,
      lastArrivalSeconds: list.reduce((m, c) => Math.max(m, c.lastArrivalSeconds), 0),
      cards: list.length,
      sent: 0,
    },
    cards: list,
  };
}

/**
 * Balance mode (§11): the same cards (one per village that receives), each with when it is
 * full before/after; the summary counts the villages that fill up before the next run, and
 * names the ones that still do, per reason.
 * @param {import('./balance-solver.js').BalancePlan} plan
 * @param {Map<number, Place>} places
 */
export function balancePlanView(plan, places) {
  const { cards } = planView({ packages: 0, perAcademy: [], transports: plan.transports, merchants: plan.merchants, longestSeconds: plan.longestSeconds, resourceHours: plan.resourceHours }, places);
  const byId = new Map(plan.receivers.map((p) => [p.id, p]));
  /** @type {(Card & { balance: { before: number, after: number } })[]} */
  const list = cards.map((c) => ({ ...c, balance: { before: byId.get(c.id)?.before ?? Infinity, after: byId.get(c.id)?.after ?? Infinity } }));
  const name = (/** @type {number} */ id) => places.get(id)?.name ?? `#${id}`;
  /** Villages that still fill up per reason (soonest first), most actionable first. */
  const whys = /** @type {const} */ (['merchants', 'room', 'reserve', 'account', 'level']);
  const below = whys.map((why) => /** @type {[typeof why, string[]]} */ ([why, plan.atRisk.filter((p) => p.why === why).sort((p, q) => p.after - q.after).map((p) => name(p.id))])).filter(([, names]) => names.length > 0);
  return {
    summary: {
      atRisk: plan.atRisk.length,
      fixed: plan.fixed,
      below,
      accountSeconds: plan.accountSeconds,
      lastArrivalSeconds: list.reduce((m, c) => Math.max(m, c.lastArrivalSeconds), 0),
      cards: list.length,
      sent: 0,
    },
    cards: list,
  };
}
