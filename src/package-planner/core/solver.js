// @ts-check
// core/solver.js — the package optimiser (DESIGN-package-planner.md §5). PURE: no DOM, no
// globals. Input: villages + options. Output: a transport plan.
//
// Model. Resources move in merchant loads: one "unit" = one merchant carrying
// `merchantCapacity` of a single resource. For a FIXED package count per academy, routing
// is a min-cost flow:
//
//   S ──merchants m[v]──> V_v ──exportable[v][k]──> P_vk ──cost dist(v,a)──> D_ak (demand)
//
// where D_ak's demand is the academy's deficit (packages × cost − what it already holds,
// rounded up to whole units). The greedy adds ONE package at a time, to the academy whose
// next package is cheapest. Each addition re-routes earlier flow through the residual
// graph, so an early choice never strands a later package (the nearest-first starvation
// of the old balancer, §9). An academy whose next package is infeasible drops out for good:
// feasibility is downward closed, so it can't come back. A short local search (take one
// package away, refill) then fixes most of what a greedy order gets wrong. Last, the
// merchants that combined loads save (one merchant carries 1000 of any mix) are credited
// back to their sources and the greedy goes on, while that adds packages.

/** @typedef {[number, number, number]} Res  wood, stone (clay), iron */
/**
 * @typedef {object} Village
 * @property {number} id
 * @property {number} x
 * @property {number} y
 * @property {Res} res            resources at home now
 * @property {number} storage     warehouse capacity
 * @property {number} merchants   merchants available at home
 * @property {boolean} [academy]  receiver-group village with an academy (a package target)
 * @property {boolean} [sender]   in the sender group (default true)
 * @property {Res} [inflight]     resources already on the way to this village
 * @property {number} [inflightSeconds]  when the last of them arrives (seconds from now)
 * @property {Res} [production]   resources per hour (warehouse margin while transports travel)
 */
/**
 * @typedef {object} Transport
 * @property {number} from
 * @property {number} to
 * @property {Res} res
 * @property {number} merchants
 * @property {number} seconds
 */
/**
 * @typedef {object} Plan
 * @property {number} packages                              total new complete packages
 * @property {{ id: number, packages: number }[]} perAcademy academies that get packages
 * @property {Transport[]} transports
 * @property {number} merchants
 * @property {number} longestSeconds
 * @property {number} resourceHours                         Σ amount × travel time
 */

export const DEFAULTS = Object.freeze({
  /** @type {Res} */ cost: [28000, 30000, 25000],
  merchantCapacity: 1000,
  /** @type {Res} */ reserve: [0, 0, 0],
  keepMerchants: 0,
  maxTravelSeconds: Infinity,
  /** World speed (`speed` in the world config). Merchants walk 6 min per field ÷ this,
   *  rounded to the second (checked against the market page); unit_speed doesn't apply. */
  worldSpeed: 1,
  bufferPct: 2,
  /** Count each academy's own production until its last planned arrival toward its packages
   *  (the setting, default on in the popup). Off: only what it holds and what is on the way. */
  countProduction: false,
  /** Noble target: stop at this many packages. */
  maxPackages: Infinity,
  /** A target's transports are left out when together no more than its own production in
   *  this many seconds (rounding noise, see withoutNoise). 0 = keep every transport. */
  noiseSeconds: 60,
  /** Prune: every pair within the travel cap is kept while there are at most this many;
   *  beyond, each source ships to its K nearest academies, K as wide as this allows… */
  pairBudget: 25000,
  /** …and never below this. A fixed K = 20 cut a dense real account (211 academies among
   *  236 villages, wood spread thin) from 85 packages to 26. */
  nearestAcademies: 20,
  /** Combined-loads refill (see optimise) only when sources × academies is at most this. */
  refillPairsUpTo: 10000,
  /** Greedy keeps a package costing up to this much more than the next-best estimate
   *  (saves re-evaluating stale estimates; 0 = strict cheapest-first). */
  greedyTolerance: 0.3,
  /** …but only within this many Dijkstra steps per network (~1 s); after that every package
   *  that fits is kept. Picking cheapest-first sets the order, not the count: on a real
   *  247-village account (2026-12-10, 119 packages within 0:30) the greedy spent 95% of its
   *  6.6 s routing packages it then undid as not the cheapest; with this, 2.8 s and the same
   *  119 packages. Accounts that stay under it plan exactly as before. Not free: too small a
   *  budget wastes resources on costly packages (the 236-village account at 0:30 needs ~4 M:
   *  2 M still 85 packages, 1 M 80); 4 M kept the count on every real case measured. */
  fillWork: 4e6,
  /** Local search: at most this many passes and this many tentative packages, and only
   *  on worlds with up to this many academies. */
  improveRounds: 3,
  improveBudget: 150,
  improveMaxAcademies: 40,
  /** Earliest last arrival: re-solve under these fractions of the first plan's last
   *  arrival, then tighten the best plan by 7% at most this many times… */
  capFactors: [0.85, 0.7, 0.6, 0.5],
  capTighten: 2,
  /** …while the work so far plus the last solve's stays within this many Dijkstra steps
   *  (~5 M/s on an M4 Pro: the real 65-village account takes ~0.5 M per solve). */
  capSearchWork: 4e6,
});

const BIG = 1 << 30;
/** Ordering penalty per merchant load for the merchant-scarce retry (see solve()). */
const MERCHANT_PENALTY = 100000;

/** Objective order: most packages, then earliest last arrival, then fewest resource-hours. */
const better = (/** @type {Plan} */ p, /** @type {Plan} */ q) =>
  p.packages !== q.packages ? p.packages > q.packages
    : p.longestSeconds !== q.longestSeconds ? p.longestSeconds < q.longestSeconds
      : p.resourceHours < q.resourceHours;

/**
 * Plan transports that complete as many packages as possible, then arrive as early as
 * possible, then cost the fewest resource-hours. See DESIGN-package-planner.md §5.
 *
 * The greedy minimises resource-hours, and on the way commits to far deliveries that a
 * tighter travel cap avoids: such a cap can even complete MORE packages. So the solve is
 * repeated under a few caps below the first plan's last arrival (the user's own max travel
 * time stays the upper bound) and the best plan is kept. The repeats stop at a work budget
 * (Dijkstra steps, so it's deterministic): big or scarce worlds get one solve, as before.
 * @param {{ villages: Village[] }} world
 * @param {Partial<typeof DEFAULTS>} [options]
 * @returns {Plan}
 */
export function solve(world, options = {}) {
  const o = { ...DEFAULTS, ...options };
  // The candidate pairs, sorted by distance, once: each solve under a cap takes a prefix.
  const pairs = candidates(world, o);
  let work = 0;
  let last = 0;
  const run = (/** @type {number} */ cap) => {
    const r = solveOnce(pairs, { ...o, maxTravelSeconds: cap });
    last = r.work;
    work += last;
    return r.plan;
  };
  let best = run(o.maxTravelSeconds);
  const first = best.longestSeconds;
  const room = () => work + last <= o.capSearchWork;
  // Sweep down from the first plan's last arrival; stop once a cap clearly loses packages.
  for (const f of o.capFactors) {
    const cap = Math.floor(first * f);
    if (cap >= best.longestSeconds) continue;
    if (!room()) break;
    const was = best.packages;
    const p = run(cap);
    if (better(p, best)) best = p;
    if (p.packages < was * 0.99) break;
  }
  // Then tighten the best plan while that keeps improving it.
  for (let i = 0; i < o.capTighten && best.longestSeconds > 0 && room(); i++) {
    const p = run(Math.floor(best.longestSeconds * 0.93));
    if (!better(p, best)) break;
    best = p;
  }
  return withoutNoise(best, world, o);
}

/**
 * Leave out a target's transports when all of them together are no more than what it
 * makes itself in `noiseSeconds` (default a minute): a card of "1 wood, 1 clay" for a
 * package that is a unit short. Topping up to exactly a whole package, then the game
 * flooring stock and countdowns, made such a card come back on every plan (live, enc1
 * 2026-12-06). The package still counts: the target's own production completes it.
 * @param {ReturnType<typeof solveOnce>['plan']} plan @param {{ villages: Village[] }} world @param {typeof DEFAULTS} o
 */
function withoutNoise(plan, world, o) {
  const byId = new Map(world.villages.map((v) => [v.id, v]));
  /** @type {Map<number, Res>} */
  const load = new Map();
  for (const t of plan.transports) load.set(t.to, /** @type {Res} */ ((load.get(t.to) ?? [0, 0, 0]).map((n, k) => n + t.res[k])));
  const noise = new Set([...load].filter(([id, l]) => {
    const prod = byId.get(id)?.production;
    return !!prod && l.every((n, k) => n <= (prod[k] * o.noiseSeconds) / 3600);
  }).map(([id]) => id));
  if (!noise.size) return plan;
  const transports = plan.transports.filter((t) => !noise.has(t.to));
  const dropped = plan.transports.filter((t) => noise.has(t.to)).reduce((sum, t) => sum + t.merchants, 0);
  return {
    ...plan,
    transports,
    merchants: transports.reduce((sum, t) => sum + t.merchants, 0),
    longestSeconds: transports.reduce((m, t) => Math.max(m, t.seconds), 0),
    resourceHours: transports.reduce((sum, t) => sum + ((t.res[0] + t.res[1] + t.res[2]) * t.seconds) / 3600, 0),
    merchantsLeft: plan.merchantsLeft + dropped,
  };
}

/** One solve under the options' travel cap. `work` = Dijkstra steps it took. */
function solveOnce(/** @type {ReturnType<typeof candidates>} */ pairs, /** @type {typeof DEFAULTS} */ o) {
  const model = buildModel(pairs, o);
  let best = optimise(model, 0);
  let work = best.work;
  // Cheapest-first spends merchants on cheap but merchant-hungry packages. When merchants
  // ran out before the resources did, retry with every merchant load made expensive (this
  // only changes the greedy's ORDER: for fixed packages the routing is the same min-cost
  // flow, since the number of loads is fixed by the deficits). Keep the better plan.
  if (best.packages < model.bound && best.merchantsLeft < 0.05 * model.merchants) {
    const alt = optimise(model, MERCHANT_PENALTY);
    work += alt.work;
    if (better(alt, best)) best = alt;
  }
  const { merchantsLeft, work: _, ...plan } = best;
  return { plan, work };
}

/**
 * How many of its nearest targets each source keeps: every pair when they fit `budget`,
 * else the widest K that does, never below `min` (build mode uses it too).
 * @param {number[]} lengths  per source, its targets within the travel time
 * @param {number} budget @param {number} min
 */
export function widestK(lengths, budget, min) {
  const pairsAt = (/** @type {number} */ k) => lengths.reduce((sum, n) => sum + Math.min(n, k), 0);
  if (pairsAt(Infinity) <= budget) return Infinity;
  // pairsAt grows with K: binary search.
  let lo = min;
  let hi = lengths.reduce((m, n) => Math.max(m, n), lo);
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pairsAt(mid) <= budget) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Candidate pairs under the user's max travel time: per source its K nearest academies,
 * nearest first. K is as wide as `pairBudget` allows (every pair when they fit), at least
 * `nearestAcademies`. Travel time grows with distance, so the K nearest within a tighter
 * cap are a prefix of each list.
 */
function candidates(/** @type {{ villages: Village[] }} */ world, /** @type {typeof DEFAULTS} */ o) {
  const villages = world.villages;
  const academies = villages.filter((v) => v.academy);
  const group = villages.filter((v) => v.sender !== false);
  const senders = group.filter((v) => v.merchants - o.keepMerchants > 0);
  // From the sender GROUP, not from who has merchants left: the trips considered (and so
  // `reach`) stay the same on a rerun after a big send.
  const nearOf = (/** @type {Village} */ v) => {
    /** @type {{ a: number, d: number, seconds: number }[]} */
    const list = [];
    for (let a = 0; a < academies.length; a++) {
      if (academies[a] === v) continue;
      const d = Math.hypot(v.x - academies[a].x, v.y - academies[a].y);
      const seconds = Math.round((d * 360) / o.worldSpeed);
      if (seconds <= o.maxTravelSeconds) list.push({ a, d, seconds });
    }
    list.sort((p, q) => p.d - q.d);
    return list;
  };
  const within = group.map(nearOf);
  const K = widestK(within.map((l) => l.length), o.pairBudget, o.nearestAcademies);
  const lists = new Map(group.map((v, i) => [v, within[i].slice(0, K)]));
  const near = senders.map((v, s) => /** @type {any[]} */ (lists.get(v)).map((e) => ({ s, ...e })));
  /** Per academy: the longest trip any sender-group village could make there (merchants or not). */
  const reach = new Array(academies.length).fill(0);
  for (const list of lists.values()) for (const e of list) reach[e.a] = Math.max(reach[e.a], e.seconds);
  return { villages, academies, senders, near, reach };
}

/** Everything about the input that doesn't depend on the plan, under the options' travel cap. */
function buildModel(/** @type {ReturnType<typeof candidates>} */ pairs, /** @type {typeof DEFAULTS} */ o) {
  const U = o.merchantCapacity;
  const c = o.cost;
  const { villages, academies, senders, near } = pairs;
  const aIndex = new Map(academies.map((a, i) => [a, i]));

  // Candidate edges within this solve's cap: a prefix of each source's list.
  /** @type {{ s: number, a: number, d: number, seconds: number }[]} */
  const edges = [];
  const longest = new Array(academies.length).fill(0);
  for (const list of near) {
    for (const e of list) {
      if (e.seconds > o.maxTravelSeconds) break;
      edges.push(e);
      longest[e.a] = Math.max(longest[e.a], e.seconds);
    }
  }
  // Production counts until what is already on the way arrives, but never past the longest
  // trip this planner could send there itself (`reach`, from the map alone): a previous
  // plan's own transports never take longer (the rerun case below), while a slow one (live,
  // enc1 2026-12-06: clay arriving in ~2 h) must not credit hours of production, which
  // planned 1-clay top-ups for packages that only exist hours later, on every run.
  const until = academies.map((a, i) => Math.min(a.inflightSeconds ?? 0, pairs.reach[i], o.maxTravelSeconds));

  // Per academy: what it holds (in-flight counts, capped by the warehouse) and the most
  // packages its warehouse allows. Imports must fit under storage − buffer − production
  // during the longest candidate trip (safe side; optimise() narrows it to the plan's own
  // longest arrival afterwards).
  const info = academies.map((a, i) => {
    const inflight = a.inflight || [0, 0, 0];
    const own = [0, 1, 2].map((k) => Math.min(a.res[k] + inflight[k], a.storage));
    /** Packages that fit when transports arrive up to `seconds` from now (and what is on the way by its own arrival). */
    const fit = (/** @type {number} */ seconds) => Math.min(...[0, 1, 2].map((k) => {
      const prod = a.production ? a.production[k] : 0;
      const limit = Math.floor(a.storage * (1 - o.bufferPct / 100) - (prod * Math.max(seconds, until[i])) / 3600);
      return Math.floor(Math.max(limit, own[k]) / c[k]);
    }));
    return { own, inflightHeld: own.map((x, k) => Math.max(0, x - a.res[k])), max: fit(longest[i]), fit };
  });

  const bound = Math.min(
    o.maxPackages,
    info.reduce((sum, x) => sum + x.max, 0),
    ...[0, 1, 2].map((k) => Math.floor((villages.reduce((sum, v) => sum + v.res[k] + (v.inflight ? v.inflight[k] : 0), 0)
      + (o.countProduction ? academies.reduce((sum, a, i) => sum + ((a.production ? a.production[k] : 0) * longest[i]) / 3600, 0) : 0)) / c[k])),
  );
  const merchants = senders.reduce((sum, v) => sum + v.merchants - o.keepMerchants, 0);

  return {
    o, academies, senders, aIndex, edges, info, bound, merchants, until,
    /** Units of resource k academy ai still needs for n packages, `credit` of its own
     *  production counted. */
    deficit: (/** @type {number} */ ai, /** @type {number} */ n, /** @type {number} */ k, credit = 0) =>
      Math.ceil(Math.max(0, n * c[k] - info[ai].own[k] - credit) / U),
    /** Whole units a village may ship of resource k; an academy keeps what its n packages need. */
    exportable: (/** @type {Village} */ v, /** @type {number} */ n, /** @type {number} */ k) => {
      const ai = aIndex.get(v);
      const keep = ai === undefined ? o.reserve[k] : Math.max(o.reserve[k], n * c[k] - info[ai].inflightHeld[k]);
      return Math.floor(Math.max(0, v.res[k] - keep) / U);
    },
  };
}

/**
 * Greedy + local search for one ordering penalty (cost added per merchant load).
 * @param {ReturnType<typeof buildModel>} model
 * @param {number} penalty
 */
function optimise(model, penalty) {
  const { o, academies, senders, aIndex, edges, info, exportable, until } = model;
  const U = o.merchantCapacity;
  const c = o.cost;
  /** Own production counted per academy and resource (#18), and the merchant loads pinned
   *  outside the network so the arrival it was counted for stays (see below). */
  // What it makes until what is already on the way arrives counts from the start: that
  // arrival is fixed, no plan can drop it (live, enc1 2026-11-28: without it, planning
  // again right after sending everything found one more load per academy to send).
  const credit = academies.map((a, ai) => [0, 1, 2].map((k) =>
    (o.countProduction && a.production ? Math.floor((a.production[k] * until[ai]) / 3600) : 0)));
  /** @type {{ e: number, k: number }[]} */
  const pins = [];
  const pinOut = new Int32Array(3 * senders.length);
  const deficit = (/** @type {number} */ a, /** @type {number} */ n, /** @type {number} */ k) => model.deficit(a, n, k, credit[a][k]);

  // Network: S = 0, V_s, P_sk, D_ak.
  const V = (/** @type {number} */ s) => 1 + s;
  const P = (/** @type {number} */ s, /** @type {number} */ k) => 1 + senders.length + 3 * s + k;
  const D = (/** @type {number} */ a, /** @type {number} */ k) => 1 + 4 * senders.length + 3 * a + k;
  const net = new FlowNetwork(1 + 4 * senders.length + 3 * academies.length);
  /** Export arcs of academies that also send: academy index -> arc per resource. */
  const exportArcs = new Map();
  /** @type {number[][]} */
  const stockArcs = [];
  const merchantArcs = senders.map((v, s) => {
    const arc = net.addArc(0, V(s), v.merchants - o.keepMerchants, 0);
    const arcs = [0, 1, 2].map((k) => net.addArc(V(s), P(s, k), exportable(v, 0, k), 0));
    stockArcs.push(arcs);
    const ai = aIndex.get(v);
    if (ai !== undefined) exportArcs.set(ai, { arcs, s });
    return arc;
  });
  const shipArcs = edges.map((e) => [0, 1, 2].map((k) => net.addArc(P(e.s, k), D(e.a, k), BIG, Math.round(e.d * 100) + penalty)));
  net.freeze();

  const n = new Array(academies.length).fill(0);
  const max = info.map((x) => x.max);
  let alive = max.map((m) => m > 0);
  /** Estimated cost of each academy's next package (exact when evaluated, then stale). */
  const key = new Array(academies.length).fill(0);
  let total = 0;
  let attempts = 0;
  let budget = Infinity;

  /** Change academy a's package count by ±1 and re-route. False if infeasible. */
  const step = (/** @type {number} */ a, /** @type {number} */ by) => {
    n[a] += by;
    total += by;
    for (let k = 0; k < 3; k++) {
      net.addDemand(D(a, k), deficit(a, n[a], k) - deficit(a, n[a] - by, k));
      const ex = exportArcs.get(a);
      if (ex) net.setCap(ex.arcs[k], exportable(academies[a], n[a], k) - pinOut[3 * ex.s + k]);
    }
    const ok = net.resolve();
    if (!ok) noteFail();
    return ok;
  };

  // Trial first. Near the end of a plan most attempts turn out impossible (a real 247-village
  // account, 2026-12-10: 71% of 4.7 s), usually on the same resource (wood, spread thin).
  // Once one has failed, each next package first routes only the resource the last one
  // failed on, then undoes it: impossible alone means impossible with the other two (they
  // only add demand), so the full routing is skipped. Possible: the full step runs exactly
  // as before, so the plan does not change (4.8 s -> 2.6 s, same packages).
  let lastFailed = 0;
  let failing = false;
  /** Remember the resource the last impossible routing stopped on (the demand left unmet). */
  const noteFail = () => {
    failing = true;
    const u = net.pending[net.pending.length - 1];
    if (u >= 1 + 4 * senders.length) lastFailed = (u - 1 - 4 * senders.length) % 3;
    else if (u >= 1 + senders.length) lastFailed = (u - 1 - senders.length) % 3;
  };
  /** The trial: can academy a's next package get its `lastFailed` resource alone? @param {number} a */
  const possible = (a) => {
    const k = lastFailed;
    const units = deficit(a, n[a] + 1, k) - deficit(a, n[a], k);
    if (!units) return true;
    const cp = net.checkpoint();
    net.addDemand(D(a, k), units);
    const ex = exportArcs.get(a);
    if (ex) net.setCap(ex.arcs[k], exportable(academies[a], n[a] + 1, k) - pinOut[3 * ex.s + k]);
    const ok = net.resolve();
    if (!ok) noteFail();
    net.rollback(cp);
    return ok;
  };

  /** Lower bound on academy a's next package: every missing load at its cheapest path. */
  const lowerBound = (/** @type {number} */ a) => {
    let lb = 0;
    for (let k = 0; k < 3; k++) {
      const units = deficit(a, n[a] + 1, k) - deficit(a, n[a], k);
      if (units) lb += units * net.cheapestPath(D(a, k));
    }
    return lb;
  };

  // Greedy: cheapest next package, evaluated lazily (try it; keep it if it's still the
  // cheapest estimate, else roll back with its now-exact cost). Before trying a stale
  // estimate, a cheap lower bound may already show it's not the cheapest (or impossible).
  let epoch = 0;
  const seen = new Array(academies.length).fill(-1);
  const fill = () => {
    while (total < o.maxPackages && attempts < budget) {
      let best = -1;
      let second = Infinity;
      for (let a = 0; a < academies.length; a++) {
        if (!alive[a]) continue;
        if (best < 0 || key[a] < key[best]) { if (best >= 0) second = Math.min(second, key[best]); best = a; }
        else second = Math.min(second, key[a]);
      }
      if (best < 0) return;
      // Past the work budget: no longer cheapest-first, any package that fits is kept.
      const tol = () => (net.work > o.fillWork ? Infinity : o.greedyTolerance);
      if (seen[best] < epoch) {
        seen[best] = epoch;
        const lb = lowerBound(best);
        if (lb === Infinity) { alive[best] = false; continue; }
        if (lb > key[best]) key[best] = lb;
        if (lb > second * (1 + tol())) continue;
      }
      if (failing && !possible(best)) { attempts++; alive[best] = false; continue; }
      const cp = net.checkpoint();
      const before = net.totalCost;
      const ok = step(best, +1);
      attempts++;
      const cost = net.totalCost - before;
      if (ok && cost <= second * (1 + tol())) {
        net.commit();
        epoch++;
        key[best] = cost;
        if (n[best] >= max[best]) alive[best] = false;
      } else {
        net.rollback(cp);
        n[best]--;
        total--;
        if (ok) { key[best] = cost; seen[best] = epoch; }
        else alive[best] = false;
      }
    }
  };
  fill();

  /** Tentative: apply `change`, refill greedily; keep it if `better(before)`, else undo. */
  const attempt = (/** @type {() => void} */ change, /** @type {(before: { total: number, cost: number }) => boolean} */ better) => {
    const cp = net.checkpoint();
    const saved = { n: [...n], key: [...key], alive, total, cost: net.totalCost };
    change();
    epoch++;
    fill();
    if (better(saved)) return net.commit(), true;
    net.rollback(cp);
    n.splice(0, n.length, ...saved.n);
    key.splice(0, key.length, ...saved.key);
    ({ alive, total } = saved);
    return false;
  };

  // Local search: take one package away from an academy and refill greedily. Keep the
  // result if it has more packages, or as many for fewer resource-hours. Bounded by a
  // budget of tentative packages. It pays off on small and mid-size worlds (up to +9% on
  // merchant-scarce ones); on big worlds each refill is slow and the spike measured no gain.
  budget = academies.length <= o.improveMaxAcademies ? attempts + o.improveBudget : 0;
  for (let round = 0, improved = true; improved && round < o.improveRounds && attempts < budget; round++) {
    improved = false;
    for (let a = 0; a < academies.length && attempts < budget; a++) {
      if (n[a] && attempt(() => { step(a, -1); alive = n.map((x, i) => i !== a && x < max[i]); },
        (was) => total > was.total || (total === was.total && net.totalCost < was.cost))) improved = true;
    }
  }

  /** @type {number[][]} edge indices into each academy */
  const into = academies.map(() => []);
  edges.forEach((e, i) => into[e.a].push(i));
  /** Academy a's farthest planned delivery now (edge index, -1 = none; a pinned load counts). */
  const farthest = (/** @type {number} */ a) => {
    let far = -1;
    for (const i of into[a]) {
      if ((far < 0 || edges[i].seconds > edges[far].seconds) && shipArcs[i].some((arc) => net.flow(arc) > 0)) far = i;
    }
    for (const p of pins) if (edges[p.e].a === a && (far < 0 || edges[p.e].seconds > edges[far].seconds)) far = p.e;
    return far;
  };

  // Production margin, narrowed. It is circular: the margin limits the plan, and the plan
  // sets the longest arrival. The greedy above assumed the longest CANDIDATE trip into each
  // academy (safe). An academy now held at that cap gets the margin of its own longest
  // planned arrival instead, and from here on only takes deliveries that arrive no later
  // (its longer arcs close). Then the greedy goes on in the same network. Valid by
  // construction, no second solve.
  const horizon = academies.map((_, a) => {
    const i = farthest(a);
    return i < 0 ? -1 : edges[i].seconds;
  });
  const raised = academies.map((_, a) => {
    if (n[a] < max[a] || horizon[a] < 0) return false;
    const m = info[a].fit(horizon[a]);
    if (m <= max[a]) return false;
    max[a] = m;
    return true;
  });
  // A copy: the greedy marks academies done in `alive`; `raised` stays the ones narrowed here.
  alive = [...raised];
  if (raised.some(Boolean)) {
    edges.forEach((e, i) => {
      if (raised[e.a] && e.seconds > horizon[e.a]) for (const arc of shipArcs[i]) net.setCap(arc, 0);
    });
    epoch++;
    budget = Infinity;
    fill();
  }

  // Own production until arrival (#18). Circular as well: what an academy makes before its
  // packages are complete depends on the plan's last arrival into it. So it is counted only
  // now, for the farthest delivery the plan makes, and one merchant load of that delivery
  // is pinned: taken out of the network (the source's merchants and stock, the academy's
  // demand), so no later re-routing can drop it. The arrival, and with it the production
  // counted, stays in the plan. The pinned resource is the one that still needs the most,
  // and keeps at least one full load. From here on packages are only added, so the pinned
  // load stays needed. It comes last, on top of the plan without it: a pin ties a load to
  // a far source that the greedy could otherwise have used for another package, and it
  // comes after the margin's arcs closed, so no re-routing moves a delivery past the
  // horizon a margin was narrowed for. Then every academy may take more packages.
  /** @returns {number} academies credited */
  const pinProduction = () => {
    // One academy at a time: each pin re-routes flow, so the next farthest delivery is read
    // after it.
    let pinned = 0;
    academies.forEach((v, a) => {
      const i = v.production && n[a] ? farthest(a) : -1;
      // No delivery later than what is on the way: its arrival is credited already.
      if (i < 0 || edges[i].seconds <= until[a]) return;
      const prod = /** @type {Res} */ (v.production);
      const e = edges[i];
      const got = prod.map((p) => Math.floor((p * e.seconds) / 3600));
      const left = (/** @type {number} */ k) => n[a] * c[k] - info[a].own[k] - got[k];
      let k = -1;
      for (let r = 0; r < 3; r++) if (net.flow(shipArcs[i][r]) > 0 && (k < 0 || left(r) > left(k))) k = r;
      if (k < 0) return;
      const was = [0, 1, 2].map((r) => deficit(a, n[a], r));
      const cp = net.checkpoint();
      credit[a] = got.map((g, r) => (r === k ? Math.min(g, Math.max(0, n[a] * c[r] - info[a].own[r] - U)) : g));
      const total = (/** @type {number} */ arc) => net.cap[arc] + net.flow(arc);
      net.addDemand(D(a, k), -1);
      net.setCap(merchantArcs[e.s], total(merchantArcs[e.s]) - 1);
      net.setCap(stockArcs[e.s][k], total(stockArcs[e.s][k]) - 1);
      for (let r = 0; r < 3; r++) net.addDemand(D(a, r), deficit(a, n[a], r) - was[r]);
      if (!net.resolve()) { net.rollback(cp); credit[a] = [0, 0, 0]; return; }
      net.commit();
      pins.push({ e: i, k });
      pinOut[3 * e.s + k]++;
      pinned++;
    });
    return pinned;
  };

  if (o.countProduction && pinProduction()) {
    alive = n.map((x, a) => x < max[a]);
    epoch++;
    budget = Infinity;
    fill();
  }

  // Read the flow back as transports; trim each academy's overshoot (< one load per
  // resource) off its farthest deliveries, so a partial last merchant only ever completes
  // a package. Nothing is dropped from the books: every planned resource is delivered.
  const readBack = () => {
    /** @type {Map<string, Transport & { d: number, s: number }>} */
    const byPair = new Map();
    /** Add `units` loads of resource k along edge i (the flow, or a pinned load). */
    const add = (/** @type {number} */ i, /** @type {number} */ k, /** @type {number} */ units) => {
      const e = edges[i];
      const id = `${e.s},${e.a}`;
      let t = byPair.get(id);
      if (!t) {
        t = { from: senders[e.s].id, to: academies[e.a].id, res: [0, 0, 0], merchants: 0, seconds: e.seconds, d: e.d, s: e.s };
        byPair.set(id, t);
      }
      t.res[k] += units * U;
    };
    edges.forEach((_, i) => {
      for (let k = 0; k < 3; k++) if (net.flow(shipArcs[i][k])) add(i, k, net.flow(shipArcs[i][k]));
    });
    for (const p of pins) add(p.e, p.k, 1);
    const transports = [...byPair.values()];
    academies.forEach((a, ai) => {
      const into = transports.filter((t) => t.to === a.id).sort((p, q) => q.d - p.d);
      const over = [0, 1, 2].map((k) => into.reduce((sum, t) => sum + t.res[k], 0) - Math.max(0, n[ai] * c[k] - info[ai].own[k] - credit[ai][k]));
      // All overshoot off ONE transport if one carries enough of each: those partial loads
      // then share merchants. Else off the farthest deliveries of each resource.
      const one = into.find((t) => t.res.every((x, k) => x >= over[k]));
      for (let k = 0; k < 3; k++) {
        for (const t of one ? [one] : into) {
          const cut = Math.min(over[k], t.res[k]);
          t.res[k] -= cut;
          over[k] -= cut;
        }
      }
    });
    const result = transports.filter((t) => t.res[0] + t.res[1] + t.res[2] > 0);
    /** Merchants each source really uses: one per 1000 of COMBINED resources. */
    const used = senders.map(() => 0);
    for (const t of result) used[t.s] += t.merchants = Math.ceil((t.res[0] + t.res[1] + t.res[2]) / U);
    return { result, used };
  };

  // Combined loads. The flow counts a merchant per 1000 of ONE resource, but after the trim
  // a merchant carries 1000 of any mix (730 wood + 270 clay = 1 merchant, not 2). Credit
  // each source the merchants that saves and let the greedy go on; keep the result only if
  // it gained packages and every source still fits its real merchants. Repeat.
  const avail = senders.map((v) => v.merchants - o.keepMerchants);
  let read = readBack();
  let next = read;
  budget = senders.length * academies.length <= o.refillPairsUpTo ? Infinity : 0;
  while (budget && attempt(() => {
    senders.forEach((_, s) => net.setCap(merchantArcs[s], avail[s] + net.flow(merchantArcs[s]) - read.used[s]));
    net.resolve();
    alive = n.map((x, i) => x < max[i]);
  }, (was) => total > was.total && (next = readBack()).used.every((u, s) => u <= avail[s]))) read = next;
  const result = read.result.map(({ d, s, ...t }) => t);

  return {
    packages: total,
    perAcademy: academies.map((a, i) => ({ id: a.id, packages: n[i] })).filter((p) => p.packages > 0),
    transports: result,
    merchants: result.reduce((sum, t) => sum + t.merchants, 0),
    longestSeconds: result.reduce((m, t) => Math.max(m, t.seconds), 0),
    resourceHours: result.reduce((sum, t) => sum + ((t.res[0] + t.res[1] + t.res[2]) * t.seconds) / 3600, 0),
    merchantsLeft: avail.reduce((sum, m, s) => sum + m - net.flow(merchantArcs[s]) - pinOut[3 * s] - pinOut[3 * s + 1] - pinOut[3 * s + 2], 0),
    work: net.work,
  };
}

/**
 * Min-cost flow on a residual graph, solved by successive shortest paths (Dijkstra with
 * node potentials). Supply comes from node 0 (S, unlimited, optional); demands sit on
 * nodes (`addDemand`). Capacities may change (`setCap`); the flow that no longer fits
 * becomes an excess/demand pair that `resolve` re-routes, so potentials stay valid.
 * Every change is logged, so a tentative step can be rolled back cheaply.
 */
export class FlowNetwork {
  /** @param {number} nodes */
  constructor(nodes) {
    this.nodes = nodes;
    /** @type {number[]} */ this._tail = [];
    /** @type {number[]} */ this._head = [];
    /** @type {number[]} */ this._cap = [];
    /** @type {number[]} */ this._cost = [];
    this.totalCost = 0;
    this.head = new Int32Array(0);
    this.cap = new Int32Array(0);
    this.cost = new Float64Array(0);
    this.adjStart = new Int32Array(0);
    this.adj = new Int32Array(0);
    this.pi = new Float64Array(nodes);
    this.bal = new Int32Array(nodes); // > 0 excess, < 0 unmet demand
    /** @type {number[]} */ this.pending = [];
    this.dist = new Float64Array(nodes).fill(Infinity);
    this.prev = new Int32Array(nodes);
    this.path = new Int32Array(nodes);
    /** @type {number[]} */ this.touched = [];
    this.heap = new MinHeap(16);
    /** Undo log: triples (array id, index, old value). */
    /** @type {number[]} */ this.log = [];
    this.open = 0;
    this.lastDist = 0;
    /** Dijkstra steps so far: a deterministic measure of solve time. */
    this.work = 0;
  }

  /** @param {number} u @param {number} v @param {number} cap @param {number} cost */
  addArc(u, v, cap, cost) {
    this._tail.push(u, v);
    this._head.push(v, u);
    this._cap.push(Math.max(0, cap), 0);
    this._cost.push(cost, -cost);
    return this._tail.length - 2;
  }

  freeze() {
    const m = this._tail.length;
    this.head = Int32Array.from(this._head);
    this.cap = Int32Array.from(this._cap);
    this.cost = Float64Array.from(this._cost);
    this.adjStart = new Int32Array(this.nodes + 1);
    for (const u of this._tail) this.adjStart[u + 1]++;
    for (let i = 0; i < this.nodes; i++) this.adjStart[i + 1] += this.adjStart[i];
    const fill = this.adjStart.slice(0, this.nodes);
    this.adj = new Int32Array(m);
    for (let e = 0; e < m; e++) this.adj[fill[this._tail[e]]++] = e;
    this.heap = new MinHeap(m + 1);
    this.arrays = [this.cap, this.pi, this.bal];
  }

  /** Logged write. @param {0|1|2} which cap, pi, bal @param {number} i @param {number} value */
  _set(which, i, value) {
    const arr = /** @type {(Int32Array|Float64Array)[]} */ (this.arrays)[which];
    if (this.open) this.log.push(which, i, arr[i]);
    arr[i] = value;
  }

  /** Start a tentative change; undo it with rollback(), keep it with commit(). */
  checkpoint() {
    this.open++;
    return { at: this.log.length, totalCost: this.totalCost, pending: [...this.pending] };
  }

  /** @param {ReturnType<FlowNetwork['checkpoint']>} cp */
  rollback(cp) {
    const arrays = /** @type {(Int32Array|Float64Array)[]} */ (this.arrays);
    for (let i = this.log.length - 3; i >= cp.at; i -= 3) arrays[this.log[i]][this.log[i + 1]] = this.log[i + 2];
    this.log.length = cp.at;
    this.totalCost = cp.totalCost;
    this.pending = cp.pending;
    if (!--this.open) this.log.length = 0;
  }

  commit() {
    if (!--this.open) this.log.length = 0;
  }

  /** @param {number} arc */
  flow(arc) {
    return this.cap[arc ^ 1];
  }

  /** @param {number} node @param {number} units */
  addDemand(node, units) {
    if (!units) return;
    this._set(2, node, this.bal[node] - units);
    this.pending.push(node);
  }

  /**
   * Set an arc's capacity. Flow above a smaller cap is cut; new room on an arc that is
   * cheaper than its potentials allow (negative reduced cost) is filled at once. Either
   * leaves an excess/demand pair at the arc's ends for resolve() to re-route.
   */
  setCap(/** @type {number} */ arc, /** @type {number} */ cap) {
    const f = this.flow(arc);
    const tail = this.head[arc ^ 1];
    const head = this.head[arc];
    const rc = this.cost[arc] + this.pi[tail] - this.pi[head];
    const target = cap < f || rc < 0 ? cap : f;
    this._set(0, arc, cap - target);
    this._set(0, arc ^ 1, target);
    const moved = target - f;
    if (!moved) return;
    this.totalCost += moved * this.cost[arc];
    this._set(2, tail, this.bal[tail] - moved);
    this._set(2, head, this.bal[head] + moved);
    this.pending.push(tail, head);
  }

  /** Route every excess and demand. False if some demand can't be met. */
  resolve() {
    const { bal, cap, cost, head, prev, path } = this;
    for (;;) {
      this.pending = this.pending.filter((v) => v !== 0 && bal[v] !== 0);
      if (!this.pending.length) return true;
      const u = this.pending[this.pending.length - 1];
      const forward = bal[u] > 0;
      const t = this._search(u, forward);
      if (t < 0) return false;
      // Path arcs from the supplying end to the demanding end, and how much fits.
      const [from, to] = forward ? [u, t] : [t, u];
      let len = 0;
      if (forward) for (let v = t; v !== u; v = head[prev[v] ^ 1]) path[len++] = prev[v];
      else for (let v = t; v !== u; v = head[prev[v]]) path[len++] = prev[v];
      let amt = Math.min(from === 0 ? BIG : bal[from], to === 0 ? BIG : -bal[to]);
      for (let i = 0; i < len; i++) amt = Math.min(amt, cap[path[i]]);
      for (let i = 0; i < len; i++) {
        const e = path[i];
        this._set(0, e, cap[e] - amt);
        this._set(0, e ^ 1, cap[e ^ 1] + amt);
        this.totalCost += amt * cost[e];
      }
      if (from !== 0) this._set(2, from, bal[from] - amt);
      if (to !== 0) this._set(2, to, bal[to] + amt);
    }
  }

  /** Cost of the cheapest path from any supply into `node` (Infinity if none). */
  cheapestPath(/** @type {number} */ node) {
    const before = this.pi[node];
    const t = this._search(node, false);
    return t < 0 ? Infinity : this.lastDist - this.pi[t] + before;
  }

  /**
   * Dijkstra on reduced costs. Forward from an excess to S or the nearest unmet demand;
   * backward from an unmet demand to S or the nearest excess. Backward keeps the search
   * local: a new package's demand sits at one academy, and its cheapest supply is usually
   * a nearby source. Updates potentials; returns the far end of the path, or -1.
   */
  _search(/** @type {number} */ start, /** @type {boolean} */ forward) {
    const { dist, prev, heap, pi, cap, cost, head, adj, adjStart, bal, touched } = this;
    for (const v of touched) dist[v] = Infinity;
    touched.length = 0;
    dist[start] = 0;
    touched.push(start);
    heap.clear();
    heap.push(start, 0);
    let target = -1;
    let dT = 0;
    while (heap.size) {
      const u = heap.popNode();
      const du = heap.lastKey;
      this.work++;
      if (du > dist[u]) continue;
      if (u !== start && (u === 0 || (forward ? bal[u] < 0 : bal[u] > 0))) { target = u; dT = du; break; }
      // Forward: arc u->v. Backward: the paired arc v->u, read against its direction.
      const flip = forward ? 0 : 1;
      const sign = forward ? 1 : -1;
      const base = du + sign * pi[u];
      for (let i = adjStart[u], end = adjStart[u + 1]; i < end; i++) {
        const e = adj[i] ^ flip;
        if (cap[e] <= 0) continue;
        const v = head[adj[i]];
        const nd = base + cost[e] - sign * pi[v];
        if (nd < dist[v]) {
          if (dist[v] === Infinity) touched.push(v);
          dist[v] = nd;
          prev[v] = e;
          heap.push(v, nd);
        }
      }
    }
    if (target < 0) return -1;
    this.lastDist = dT;
    // Potentials: π += min(dist, dT) forward (−= backward). Only differences matter, so
    // the dT every other node would get is left out and only nodes closer than dT move.
    for (const v of touched) if (dist[v] < dT) this._set(1, v, pi[v] + (forward ? dist[v] - dT : dT - dist[v]));
    return target;
  }
}

/** Binary min-heap of (node, key) pairs with lazy deletion. */
class MinHeap {
  /** @param {number} capacity */
  constructor(capacity) {
    this.nodes = new Int32Array(capacity);
    this.keys = new Float64Array(capacity);
    this.size = 0;
    this.lastKey = 0;
  }
  clear() { this.size = 0; }
  /** @param {number} node @param {number} key */
  push(node, key) {
    if (this.size === this.nodes.length) this._grow();
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= key) break;
      this.nodes[i] = this.nodes[p];
      this.keys[i] = this.keys[p];
      i = p;
    }
    this.nodes[i] = node;
    this.keys[i] = key;
  }
  popNode() {
    const top = this.nodes[0];
    this.lastKey = this.keys[0];
    const n = --this.size;
    const node = this.nodes[n];
    const key = this.keys[n];
    let i = 0;
    for (;;) {
      let ch = 2 * i + 1;
      if (ch >= n) break;
      if (ch + 1 < n && this.keys[ch + 1] < this.keys[ch]) ch++;
      if (this.keys[ch] >= key) break;
      this.nodes[i] = this.nodes[ch];
      this.keys[i] = this.keys[ch];
      i = ch;
    }
    this.nodes[i] = node;
    this.keys[i] = key;
    return top;
  }
  _grow() {
    const nodes = new Int32Array(this.nodes.length * 2);
    const keys = new Float64Array(this.keys.length * 2);
    nodes.set(this.nodes);
    keys.set(this.keys);
    this.nodes = nodes;
    this.keys = keys;
  }
}
