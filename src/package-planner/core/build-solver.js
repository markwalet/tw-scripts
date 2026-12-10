// @ts-check
// package-planner/core/build-solver.js — build mode's optimiser (DESIGN-package-planner.md
// §10). PURE. Same network as the package solver (§5): one unit = one merchant carrying
// `merchantCapacity` of one resource, routed as a min-cost flow
//
//   S ──merchants──> V_s ──exportable──> P_sk ──distance──> D_ak (a target's deficit)
//
// but the demand is a chain of build steps per target (Account Manager village), each step
// all three resources at once and only for that village, in order. Each village first
// takes the steps its own stock pays for (free). Then, repeatedly, the village with the
// LOWEST covered time gets its next step (ties: fewest resources per build-minute, then
// village id); a step that can't be routed ends that village's chain. Covered time = the
// queue's remaining time + the steps planned. Stops when every village reaches the target
// (the chain is cut there) or nothing more fits.
//
// Production (setting): what the village makes until the EARLIEST moment a transport
// could arrive (its nearest candidate sender's trip), and never past the step's start
// (start_i = queue + Σ earlier steps), counts toward step i. Not until the step's start:
// that left a village short until seconds before its queue ran dry, while the Account
// Manager only queues once the resources are there (live, enc1 2026-11-22). Warehouse:
// what a delivery brings, plus stock, in-flight and production until it arrives, fits the
// warehouse minus the buffer; senders too far for that are closed for that target (the
// first version used the longest candidate trip, up to the 4:00 travel cap: enc1
// 2026-11-26, a step that fit with minutes to spare was never planned). Not in v1: the travel-cap search, combined loads and local search of §5.

import { FlowNetwork, widestK } from './solver.js';

/** @typedef {[number, number, number]} Res */
/** @typedef {{ cost: Res, seconds: number }} BuildStep */
/**
 * @typedef {import('./solver.js').Village & { build?: { queueSeconds: number, steps: BuildStep[], end?: import('./build-chain.js').End } }} BuildVillage
 *   `build`: an Account Manager village in the receiver group, its steps cut at the target;
 *   `end` = why its steps stop (build-chain.js)
 */
/** @typedef {import('./solver.js').Transport} Transport */
/**
 * Why a village stays below the target: its steps ran out (template done, farm at its
 * maximum and full, a step bigger than the warehouse, a building the world doesn't have),
 * the warehouse can't hold the next step on top of what it has (`storage` too), or the next
 * step can't be routed (`short`: resources or merchants within the travel time).
 * @typedef {'done' | 'farm' | 'storage' | 'unknown' | 'short'} Why
 */
/**
 * @typedef {object} BuildPlan
 * @property {{ id: number, before: number, after: number, free: number, steps: number, reached: boolean, why: Why | null }[]} targets
 *   per AM village: covered seconds from its own stock (before, its first `free` steps) and
 *   with the plan (after, its first `steps` steps); `why` it stays below the target (null = reached)
 * @property {number} reached        villages at or over the target with the plan
 * @property {number} reachedBefore  …and from their own stock alone
 * @property {Transport[]} transports
 * @property {number} merchants
 * @property {number} longestSeconds
 * @property {number} resourceHours
 */

export const BUILD_DEFAULTS = Object.freeze({
  merchantCapacity: 1000,
  /** @type {Res} */ reserve: [0, 0, 0],
  keepMerchants: 0,
  maxTravelSeconds: Infinity,
  worldSpeed: 1,
  bufferPct: 2,
  countProduction: false,
  /** Building time each village should have covered. */
  targetSeconds: 3600,
  /** Candidate pairs: every one within the max travel time while they fit this budget,
   *  beyond it each sender's K nearest targets, K as wide as it allows (as §5). */
  pairBudget: 25000,
  /** …but never fewer than this many per sender. */
  nearestTargets: 20,
});

const BIG = 1 << 30;

/**
 * @param {{ villages: BuildVillage[] }} world
 * @param {Partial<typeof BUILD_DEFAULTS>} [options]
 * @returns {BuildPlan}
 */
export function solveBuild(world, options = {}) {
  const o = { ...BUILD_DEFAULTS, ...options };
  const U = o.merchantCapacity;
  const villages = world.villages;
  const targets = villages.filter((v) => v.build);
  const senders = villages.filter((v) => v.sender !== false && v.merchants - o.keepMerchants > 0);
  const tIndex = new Map(targets.map((t, i) => [t, i]));

  // Candidate pairs within the max travel time: every pair while they fit the budget, else
  // per sender its K nearest targets (§5's pair budget; a fixed 20 nearest left a dense
  // 236-village account at 27 of 173 villages reaching the hour instead of 63).
  const within = senders.map((v) => {
    /** @type {{ a: number, d: number, seconds: number }[]} */
    const list = [];
    targets.forEach((t, a) => {
      if (t === v) return;
      const d = Math.hypot(v.x - t.x, v.y - t.y);
      const seconds = Math.round((d * 360) / o.worldSpeed);
      if (seconds <= o.maxTravelSeconds) list.push({ a, d, seconds });
    });
    return list.sort((p, q) => p.d - q.d);
  });
  const K = widestK(within.map((l) => l.length), o.pairBudget, o.nearestTargets);
  /** @type {{ s: number, a: number, d: number, seconds: number }[]} */
  const edges = [];
  /** Per target its nearest candidate trip: production counts until then (0 = none). */
  const shortest = targets.map(() => Infinity);
  within.forEach((list, s) => {
    for (const e of list.slice(0, K)) {
      edges.push({ s, ...e });
      shortest[e.a] = Math.min(shortest[e.a], e.seconds);
    }
  });

  // Per target: what it holds, what each step count needs, how many steps fit.
  const info = targets.map((t, a) => {
    const b = /** @type {NonNullable<BuildVillage['build']>} */ (t.build);
    const inflight = t.inflight || [0, 0, 0];
    const own = [0, 1, 2].map((k) => Math.min(t.res[k] + inflight[k], t.storage));
    const inflightHeld = own.map((x, k) => Math.max(0, x - t.res[k]));
    const prod = t.production || [0, 0, 0];
    const until = Number.isFinite(shortest[a]) ? shortest[a] : 0;
    const room = Math.floor(t.storage * (1 - o.bufferPct / 100));
    /** covered[n] = queue + first n steps; fromHome[n][k] = what n steps need from stock + in-flight. */
    const covered = [b.queueSeconds];
    const fromHome = [[0, 0, 0]];
    const cum = [0, 0, 0];
    let start = b.queueSeconds;
    for (const st of b.steps) {
      const prev = fromHome[fromHome.length - 1];
      fromHome.push([0, 1, 2].map((k) => {
        cum[k] += st.cost[k];
        const credit = o.countProduction ? Math.floor((prod[k] * Math.min(start, until)) / 3600) : 0;
        return Math.max(prev[k], cum[k] - credit);
      }));
      start += st.seconds;
      covered.push(start);
    }
    // A shortfall the village makes within a minute is no transport (re-planning right
    // after sending left 1-4 of a resource short: rounding of the production estimate).
    const grace = o.countProduction ? prod.map((p) => Math.floor(p / 60)) : [0, 0, 0];
    const need = fromHome.map((h) => h.map((x, k) => (x - own[k] > grace[k] ? x - own[k] : 0)));
    /**
     * The longest trip a delivery for the first n steps may take: what it brings plus what
     * the village holds and makes until it arrives must fit the warehouse (minus buffer).
     * -1 = doesn't fit even arriving now.
     * @param {number} n
     */
    const trip = (n) => {
      let r = Infinity;
      for (let k = 0; k < 3; k++) {
        const x = need[n][k];
        if (!x) continue;
        const slack = room - own[k] - x;
        if (slack < 0) return -1;
        if (prod[k] > 0) r = Math.min(r, (slack * 3600) / prod[k]);
      }
      return r;
    };
    // Steps that fit the warehouse with its nearest sender (need only grows: a prefix).
    let max = 0;
    while (max < b.steps.length && trip(max + 1) >= until) max++;
    // Steps its own stock pays for: taken first, for free.
    let free = 0;
    while (free < max && need[free + 1].every((x) => x === 0)) free++;
    return { b, own, inflightHeld, covered, fromHome, need, max, free, trip };
  });

  const deficit = (/** @type {number} */ a, /** @type {number} */ n, /** @type {number} */ k) => Math.ceil(info[a].need[n][k] / U);
  const n = info.map((x) => x.free);
  /**
   * Whole units a village may ship of resource k. A target keeps what ALL its own steps up
   * to the target need, planned or not, and also those its warehouse can't hold yet: a
   * village below the target never gives away what it needs itself (live, enc1 2026-11-25:
   * receivers short of clay shipped their wood and iron out; 2026-11-26: 165, waiting for
   * its warehouse upgrade before Clay pit 30, shipped its wood, clay and iron out). Only its
   * surplus beyond that is shipped.
   */
  const exportable = (/** @type {BuildVillage} */ v, /** @type {number} */ k) => {
    const a = tIndex.get(v);
    const keep = a === undefined ? o.reserve[k] : Math.max(o.reserve[k], info[a].fromHome[info[a].b.steps.length][k] - info[a].inflightHeld[k]);
    return Math.floor(Math.max(0, v.res[k] - keep) / U);
  };

  const V = (/** @type {number} */ s) => 1 + s;
  const P = (/** @type {number} */ s, /** @type {number} */ k) => 1 + senders.length + 3 * s + k;
  const D = (/** @type {number} */ a, /** @type {number} */ k) => 1 + 4 * senders.length + 3 * a + k;
  const net = new FlowNetwork(1 + 4 * senders.length + 3 * targets.length);
  // A receiver's surplus is the last resort: every unit it ships costs more than the
  // longest route, so any sender outside the receiver group that can deliver goes first.
  const lastResort = 1 + edges.reduce((m, e) => Math.max(m, Math.round(e.d * 100)), 0);
  senders.forEach((v, s) => {
    net.addArc(0, V(s), v.merchants - o.keepMerchants, 0);
    for (let k = 0; k < 3; k++) net.addArc(V(s), P(s, k), exportable(v, k), tIndex.has(v) ? lastResort : 0);
  });
  const shipArcs = edges.map((e) => [0, 1, 2].map((k) => net.addArc(P(e.s, k), D(e.a, k), BIG, Math.round(e.d * 100))));
  net.freeze();
  /** @type {number[][]} per target its edges (indexes), to close the ones too long for its warehouse */
  const into = targets.map(() => /** @type {number[]} */ ([]));
  edges.forEach((e, i) => into[e.a].push(i));

  // Greedy: lowest covered time first, one step at a time.
  const T = o.targetSeconds;
  const alive = info.map((x, a) => n[a] < x.max && x.covered[n[a]] < T);
  /** Resources per build-minute of a's next step (the tie-break: cheap minutes first). */
  const rate = (/** @type {number} */ a) => {
    const st = info[a].b.steps[n[a]];
    return (st.cost[0] + st.cost[1] + st.cost[2]) / Math.max(1, st.seconds);
  };
  for (;;) {
    let best = -1;
    for (let a = 0; a < targets.length; a++) {
      if (!alive[a]) continue;
      if (best < 0) { best = a; continue; }
      const ca = info[a].covered[n[a]];
      const cb = info[best].covered[n[best]];
      if (ca < cb || (ca === cb && (rate(a) < rate(best) || (rate(a) === rate(best) && targets[a].id < targets[best].id)))) best = a;
    }
    if (best < 0) break;
    const a = best;
    const cp = net.checkpoint();
    n[a] += 1;
    for (let k = 0; k < 3; k++) net.addDemand(D(a, k), deficit(a, n[a], k) - deficit(a, n[a] - 1, k));
    // Warehouse margin: senders farther than its production leaves room for are closed
    // (only ever more of them as steps are added; a rollback reopens them).
    const r = info[a].trip(n[a]);
    for (const i of into[a]) if (edges[i].seconds > r) for (let k = 0; k < 3; k++) net.setCap(shipArcs[i][k], 0);
    if (net.resolve()) {
      net.commit();
      if (n[a] >= info[a].max || info[a].covered[n[a]] >= T) alive[a] = false;
    } else {
      net.rollback(cp);
      n[a] -= 1;
      alive[a] = false;
    }
  }

  // Read the flow back as transports; trim each target's overshoot (< one load per
  // resource) off one transport that carries enough of each, else off the farthest ones.
  /** @type {Map<string, Transport & { d: number }>} */
  const byPair = new Map();
  edges.forEach((e, i) => {
    for (let k = 0; k < 3; k++) {
      const f = net.flow(shipArcs[i][k]);
      if (!f) continue;
      const id = `${e.s},${e.a}`;
      let t = byPair.get(id);
      if (!t) byPair.set(id, (t = { from: senders[e.s].id, to: targets[e.a].id, res: [0, 0, 0], merchants: 0, seconds: e.seconds, d: e.d }));
      t.res[k] += f * U;
    }
  });
  const all = [...byPair.values()];
  targets.forEach((v, a) => {
    const into = all.filter((t) => t.to === v.id).sort((p, q) => q.d - p.d);
    const over = [0, 1, 2].map((k) => into.reduce((sum, t) => sum + t.res[k], 0) - info[a].need[n[a]][k]);
    const one = into.find((t) => t.res.every((x, k) => x >= over[k]));
    for (let k = 0; k < 3; k++) {
      for (const t of one ? [one] : into) {
        const cut = Math.min(over[k], t.res[k]);
        t.res[k] -= cut;
        over[k] -= cut;
      }
    }
  });
  const transports = all.filter((t) => t.res[0] + t.res[1] + t.res[2] > 0).map(({ d, ...t }) => {
    t.merchants = Math.ceil((t.res[0] + t.res[1] + t.res[2]) / U);
    return t;
  });

  const perTarget = targets.map((v, a) => {
    const after = info[a].covered[n[a]];
    const { b, max } = info[a];
    /** @type {Why | null} */
    const why = after >= T ? null
      : n[a] >= b.steps.length ? (b.end && b.end !== 'horizon' ? b.end : 'done')
        : n[a] >= max ? 'storage' : 'short';
    return { id: v.id, before: info[a].covered[info[a].free], after, free: info[a].free, steps: n[a], reached: after >= T, why };
  });
  return {
    targets: perTarget,
    reached: perTarget.filter((p) => p.reached).length,
    reachedBefore: perTarget.filter((p) => p.before >= T).length,
    transports,
    merchants: transports.reduce((sum, t) => sum + t.merchants, 0),
    longestSeconds: transports.reduce((m, t) => Math.max(m, t.seconds), 0),
    resourceHours: transports.reduce((sum, t) => sum + ((t.res[0] + t.res[1] + t.res[2]) * t.seconds) / 3600, 0),
  };
}
