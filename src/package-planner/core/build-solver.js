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
// Manager only queues once the resources are there (live, enc1 2026-11-22). The warehouse
// margin uses the longest candidate trip (as §5's first step). Not in v1: the travel-cap search, combined loads and local search of §5.

import { FlowNetwork } from './solver.js';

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
  nearestTargets: 20,
  allPairsUpTo: 10000,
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

  // Candidate pairs: per sender its K nearest targets (all on small worlds), within max travel.
  const K = senders.length * targets.length <= o.allPairsUpTo ? Infinity : o.nearestTargets;
  /** @type {{ s: number, a: number, d: number, seconds: number }[]} */
  const edges = [];
  const longest = targets.map(() => 0);
  /** Per target its nearest candidate trip: production counts until then (0 = none). */
  const shortest = targets.map(() => Infinity);
  senders.forEach((v, s) => {
    /** @type {typeof edges} */
    const list = [];
    targets.forEach((t, a) => {
      if (t === v) return;
      const d = Math.hypot(v.x - t.x, v.y - t.y);
      const seconds = Math.round((d * 360) / o.worldSpeed);
      if (seconds <= o.maxTravelSeconds) list.push({ s, a, d, seconds });
    });
    list.sort((p, q) => p.d - q.d);
    for (const e of list.slice(0, K)) {
      edges.push(e);
      longest[e.a] = Math.max(longest[e.a], e.seconds);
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
    const limit = [0, 1, 2].map((k) => Math.floor(t.storage * (1 - o.bufferPct / 100) - (prod[k] * longest[a]) / 3600));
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
    // Steps that fit the warehouse (need only grows, so it's a prefix).
    let max = 0;
    while (max < b.steps.length && need[max + 1].every((x, k) => !x || own[k] + x <= Math.max(limit[k], own[k]))) max++;
    // Steps its own stock pays for: taken first, for free.
    let free = 0;
    while (free < max && need[free + 1].every((x) => x === 0)) free++;
    return { b, own, inflightHeld, covered, fromHome, need, max, free };
  });

  const deficit = (/** @type {number} */ a, /** @type {number} */ n, /** @type {number} */ k) => Math.ceil(info[a].need[n][k] / U);
  const n = info.map((x) => x.free);
  /** Whole units a village may ship of resource k; a target keeps what its own n steps need. */
  const exportable = (/** @type {BuildVillage} */ v, /** @type {number} */ k) => {
    const a = tIndex.get(v);
    const keep = a === undefined ? o.reserve[k] : Math.max(o.reserve[k], info[a].fromHome[n[a]][k] - info[a].inflightHeld[k]);
    return Math.floor(Math.max(0, v.res[k] - keep) / U);
  };

  const V = (/** @type {number} */ s) => 1 + s;
  const P = (/** @type {number} */ s, /** @type {number} */ k) => 1 + senders.length + 3 * s + k;
  const D = (/** @type {number} */ a, /** @type {number} */ k) => 1 + 4 * senders.length + 3 * a + k;
  const net = new FlowNetwork(1 + 4 * senders.length + 3 * targets.length);
  /** @type {Map<number, number[]>} target index -> its own export arcs */
  const exportArcs = new Map();
  senders.forEach((v, s) => {
    net.addArc(0, V(s), v.merchants - o.keepMerchants, 0);
    const arcs = [0, 1, 2].map((k) => net.addArc(V(s), P(s, k), exportable(v, k), 0));
    const a = tIndex.get(v);
    if (a !== undefined) exportArcs.set(a, arcs);
  });
  const shipArcs = edges.map((e) => [0, 1, 2].map((k) => net.addArc(P(e.s, k), D(e.a, k), BIG, Math.round(e.d * 100))));
  net.freeze();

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
    for (let k = 0; k < 3; k++) {
      net.addDemand(D(a, k), deficit(a, n[a], k) - deficit(a, n[a] - 1, k));
      const ex = exportArcs.get(a);
      if (ex) net.setCap(ex[k], exportable(targets[a], k));
    }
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
