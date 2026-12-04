// @ts-check
// package-planner/core/balance-solver.js — balance mode's optimiser (DESIGN-package-planner.md
// §11). PURE. Goal: no warehouse fills up before the next run (the horizon, a setting).
//
// Per resource the ACCOUNT LEVEL is the moment every village would be full if the stock
// were spread perfectly: the T where Σ clamp(room − production·T, 0, room) = Σ held, over
// the villages taking part (sender or receiver group). A village's own LEVEL is the stock
// at which it is full at that same moment: room − production·T. Then:
//   - a village SENDS a resource only when it is full before the horizon (no churn), and
//     then down to its level (the most time per trip);
//   - a village RECEIVES up to its level, and never above what keeps it from filling up
//     before the horizon itself;
//   - a trip is at most as long as that leaves room for the receiver's production;
//   - whole merchant loads only; reserve and merchants to keep apply; on the way = there.
// Routed as one min-cost flow on the §5 network
//
//   S ──merchants──> V_s ──surplus──> P_sk ──distance──> R_rk ──room──> Z  (demand: all surplus)
//   S ──────────────────────────── unshipped (cost M) ─────────────────> Z
//
// so the flow ships as much surplus as fits (each shipped unit saves M) along the nearest
// routes. A sender's surplus comes in two tiers: the loads that keep it from filling up
// before the horizon first, the loads down to its level after (cost E): short of merchants
// or room, every village gets past the horizon before any goes further. A receiver's room
// comes in four bands by how full it already is (of its level): an empty village is
// preferred over a nearly full one up to `emptyFirstFields` farther away, so low villages
// fill up as a side effect (it never changes how much ships, only where to). When the
// account level is before the horizon, moving can't prevent it: the plan reports it
// (spend that resource) instead of shipping without effect.

import { FlowNetwork } from './solver.js';

/** @typedef {[number, number, number]} Res */
/**
 * @typedef {import('./solver.js').Village & { receiver?: boolean }} BalanceVillage
 *   `receiver`: in the receiver group (default true); `production` per hour (none = 0)
 */
/** @typedef {import('./solver.js').Transport} Transport */
/**
 * Why a village still fills up before the horizon: the whole account does (`account`), it is
 * less than a merchant load above its level (`level`: the account level is just past the
 * horizon), its merchants can't carry its surplus (`merchants`), its reserve keeps it
 * (`reserve`), or no village within reach has room (`room`).
 * @typedef {'account' | 'level' | 'merchants' | 'reserve' | 'room'} BalanceWhy
 */
/**
 * @typedef {object} BalancePlan
 * @property {{ id: number, before: number, after: number, why: BalanceWhy | null }[]} atRisk
 *   villages that may send and fill up before the horizon: seconds until the first resource
 *   is full, now and after the plan; `why` it still does (null = it no longer does)
 * @property {{ id: number, before: number, after: number }[]} receivers  seconds until full (resources received)
 * @property {number} fixed            at-risk villages that no longer fill up before the horizon
 * @property {Res} accountSeconds      per resource: when every village is full (Infinity = never)
 * @property {Transport[]} transports
 * @property {number} merchants
 * @property {number} longestSeconds
 * @property {number} resourceHours
 */

export const BALANCE_DEFAULTS = Object.freeze({
  merchantCapacity: 1000,
  /** @type {Res} */ reserve: [0, 0, 0],
  keepMerchants: 0,
  maxTravelSeconds: Infinity,
  worldSpeed: 1,
  bufferPct: 2,
  /** The next run: no warehouse should fill up before it. */
  horizonSeconds: 8 * 3600,
  nearestReceivers: 20,
  allPairsUpTo: 10000,
  /** How much farther (fields) an empty receiver may be than one almost at its level. */
  emptyFirstFields: 10,
});

const BIG = 1 << 30;
/** Cost of a unit left unshipped: more than any route (even a rerouting path) costs. */
const UNSHIPPED = 1e9;
/** Cost of a load beyond what keeps its village from filling up before the horizon. */
const EXTRA = 1e6;

/**
 * When every village is full of one resource: the T (seconds) where the levels add up to
 * what they hold. 0 = already full; Infinity = never (no production, or the villages
 * without production can hold it all).
 * @param {number[]} room @param {number[]} held @param {number[]} prod  per hour
 */
export function accountSeconds(room, held, prod) {
  const sum = (/** @type {number} */ T) => room.reduce((s, r, i) => s + Math.min(r, Math.max(0, r - (prod[i] * T) / 3600)), 0);
  const total = held.reduce((s, x) => s + x, 0);
  if (total >= sum(0)) return 0;
  let hi = 0;
  room.forEach((r, i) => { if (prod[i] > 0) hi = Math.max(hi, (r * 3600) / prod[i]); });
  if (total <= sum(hi)) return Infinity;
  let lo = 0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (sum(mid) > total) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * @param {{ villages: BalanceVillage[] }} world
 * @param {Partial<typeof BALANCE_DEFAULTS>} [options]
 * @returns {BalancePlan}
 */
export function solveBalance(world, options = {}) {
  const o = { ...BALANCE_DEFAULTS, ...options };
  const U = o.merchantCapacity;
  const H = o.horizonSeconds;
  const vs = world.villages;
  const room = vs.map((v) => Math.floor(v.storage * (1 - o.bufferPct / 100)));
  const held = vs.map((v) => /** @type {Res} */ ([0, 1, 2].map((k) => Math.min(v.res[k] + (v.inflight?.[k] ?? 0), v.storage))));
  const prod = vs.map((v) => v.production ?? [0, 0, 0]);
  /** Seconds until resource k is full at x held. @param {number} i @param {number} k @param {number} x */
  const fullIn = (i, k, x) => (x >= room[i] ? 0 : prod[i][k] > 0 ? ((room[i] - x) * 3600) / prod[i][k] : Infinity);

  const isSender = (/** @type {BalanceVillage} */ v) => v.sender !== false;
  const isReceiver = (/** @type {BalanceVillage} */ v) => v.receiver !== false;
  const part = vs.map((v, i) => i).filter((i) => isSender(vs[i]) || isReceiver(vs[i]));
  const account = /** @type {Res} */ ([0, 1, 2].map((k) => accountSeconds(part.map((i) => room[i]), part.map((i) => held[i][k]), part.map((i) => prod[i][k]))));
  /**
   * A village's level: the stock at which it is full when the account is (never full: the
   * producing villages hold nothing, the others hold it).
   * @param {number} i @param {number} k
   */
  const level = (i, k) => (prod[i][k] > 0 ? Math.min(room[i], Math.max(0, room[i] - (prod[i][k] * account[k]) / 3600)) : room[i]);

  // Senders: villages in the sender group that fill up before the horizon, per resource
  // the whole loads above their level (and their reserve).
  /** @type {number[]} */
  const risk = vs.map((v, i) => i).filter((i) => isSender(vs[i]) && [0, 1, 2].some((k) => fullIn(i, k, held[i][k]) < H));
  const senders = risk.filter((i) => vs[i].merchants - o.keepMerchants > 0);
  const surplus = senders.map((i) => [0, 1, 2].map((k) => {
    if (fullIn(i, k, held[i][k]) >= H) return 0;
    const above = held[i][k] - level(i, k);
    return Math.floor(Math.max(0, Math.min(above, vs[i].res[k] - o.reserve[k])) / U);
  }));
  /** Of the surplus, the loads that keep the sender from filling up before the horizon. */
  const urgent = senders.map((i, s) => [0, 1, 2].map((k) => Math.min(surplus[s][k], Math.ceil(Math.max(0, held[i][k] - (room[i] - (prod[i][k] * H) / 3600)) / U))));
  // Receivers: room up to their level, and never so much that they fill up before the horizon.
  const sending = new Set(senders.filter((i, s) => surplus[s].some((x) => x > 0)));
  /** @type {number[]} */
  const recv = vs.map((v, i) => i).filter((i) => isReceiver(vs[i]) && !sending.has(i));
  const accept = recv.map((i) => [0, 1, 2].map((k) => {
    const top = Math.min(level(i, k), room[i] - (prod[i][k] * H) / 3600);
    return Math.floor(Math.max(0, top - held[i][k]) / U);
  }));

  // Candidate pairs: per sender its K nearest receivers (all on small worlds), within max travel.
  const K = senders.length * recv.length <= o.allPairsUpTo ? Infinity : o.nearestReceivers;
  /** @type {{ s: number, r: number, d: number, seconds: number }[]} */
  const edges = [];
  senders.forEach((i, s) => {
    if (!surplus[s].some((x) => x > 0)) return;
    /** @type {typeof edges} */
    const list = [];
    recv.forEach((j, r) => {
      if (!accept[r].some((x) => x > 0)) return;
      const d = Math.hypot(vs[i].x - vs[j].x, vs[i].y - vs[j].y);
      const seconds = Math.round((d * 360) / o.worldSpeed);
      if (seconds <= o.maxTravelSeconds) list.push({ s, r, d, seconds });
    });
    list.sort((p, q) => p.d - q.d);
    edges.push(...list.slice(0, K));
  });

  const V = (/** @type {number} */ s) => 1 + s;
  const P = (/** @type {number} */ s, /** @type {number} */ k) => 1 + senders.length + 3 * s + k;
  const R = (/** @type {number} */ r, /** @type {number} */ k) => 1 + 4 * senders.length + 3 * r + k;
  const Z = 1 + 4 * senders.length + 3 * recv.length;
  const net = new FlowNetwork(Z + 1);
  const merchantArcs = senders.map((i, s) => net.addArc(0, V(s), vs[i].merchants - o.keepMerchants, 0));
  senders.forEach((i, s) => {
    for (let k = 0; k < 3; k++) {
      net.addArc(V(s), P(s, k), urgent[s][k], 0);
      net.addArc(V(s), P(s, k), surplus[s][k] - urgent[s][k], EXTRA);
    }
  });
  // A trip may take as long as the receiver's room leaves for its production: up to the
  // later of the account level and the horizon (what it accepts is bounded by both).
  const shipArcs = edges.map((e) => [0, 1, 2].map((k) => {
    const ok = e.seconds <= Math.max(H, account[k]) && surplus[e.s][k] > 0 && accept[e.r][k] > 0;
    return ok ? net.addArc(P(e.s, k), R(e.r, k), BIG, Math.round(e.d * 100)) : -1;
  }));
  // Room in four bands of the receiver's level (0-25%, … 75-100% full after the load): the
  // emptier the band, the cheaper; the fullest costs `emptyFirstFields` of distance.
  recv.forEach((j, r) => {
    for (let k = 0; k < 3; k++) {
      if (!accept[r][k]) continue;
      const lv = level(j, k);
      const top = held[j][k] + accept[r][k] * U;
      /** Loads that fit below stock x. @param {number} x */
      const upTo = (x) => Math.floor(Math.max(0, Math.min(top, x) - held[j][k]) / U);
      for (let b = 0; b < 4; b++) {
        const units = b === 3 ? accept[r][k] - upTo((3 / 4) * lv) : upTo(((b + 1) / 4) * lv) - upTo((b / 4) * lv);
        if (units > 0) net.addArc(R(r, k), Z, units, Math.round((o.emptyFirstFields * 100 * b) / 3));
      }
    }
  });
  const total = surplus.reduce((sum, x) => sum + x[0] + x[1] + x[2], 0);
  net.addArc(0, Z, total, UNSHIPPED);
  net.freeze();
  net.addDemand(Z, total);
  net.resolve();

  /** @type {Map<string, Transport & { d: number }>} */
  const byPair = new Map();
  const sent = vs.map(() => [0, 0, 0]);
  const got = vs.map(() => [0, 0, 0]);
  edges.forEach((e, n) => {
    for (let k = 0; k < 3; k++) {
      const arc = shipArcs[n][k];
      const f = arc < 0 ? 0 : net.flow(arc);
      if (!f) continue;
      const from = vs[senders[e.s]];
      const to = vs[recv[e.r]];
      const id = `${from.id},${to.id}`;
      let t = byPair.get(id);
      if (!t) byPair.set(id, (t = { from: from.id, to: to.id, res: [0, 0, 0], merchants: 0, seconds: e.seconds, d: e.d }));
      t.res[k] += f * U;
      t.merchants += f;
      sent[senders[e.s]][k] += f * U;
      got[recv[e.r]][k] += f * U;
    }
  });
  const transports = [...byPair.values()].sort((p, q) => p.d - q.d).map(({ d, ...t }) => t);

  /** Seconds until the first resource of village i is full, after `delta`. @param {number} i @param {number[]} [delta] */
  const firstFull = (i, delta = [0, 0, 0]) => Math.min(...[0, 1, 2].map((k) => fullIn(i, k, held[i][k] + delta[k])));
  const sIndex = new Map(senders.map((i, s) => [i, s]));
  const atRisk = risk.map((i) => {
    const after = firstFull(i, sent[i].map((x) => -x));
    /** @type {BalanceWhy | null} */
    let why = null;
    if (after < H) {
      const ks = [0, 1, 2].filter((k) => fullIn(i, k, held[i][k] - sent[i][k]) < H);
      const s = sIndex.get(i);
      if (ks.some((k) => account[k] < H)) why = 'account';
      else if (ks.every((k) => held[i][k] - sent[i][k] - level(i, k) < U)) why = 'level';
      else if (s === undefined || net.flow(merchantArcs[s]) >= vs[i].merchants - o.keepMerchants) why = 'merchants';
      else if (ks.some((k) => vs[i].res[k] - sent[i][k] - o.reserve[k] < U && held[i][k] - sent[i][k] - level(i, k) >= U)) why = 'reserve';
      else why = 'room';
    }
    return { id: vs[i].id, before: firstFull(i), after, why };
  });
  const receivers = recv.filter((j) => got[j].some((x) => x > 0)).map((j) => {
    const ks = [0, 1, 2].filter((k) => got[j][k] > 0);
    return {
      id: vs[j].id,
      before: Math.min(...ks.map((k) => fullIn(j, k, held[j][k]))),
      after: Math.min(...ks.map((k) => fullIn(j, k, held[j][k] + got[j][k]))),
    };
  });
  return {
    atRisk,
    receivers,
    fixed: atRisk.filter((p) => !p.why).length,
    accountSeconds: account,
    transports,
    merchants: transports.reduce((sum, t) => sum + t.merchants, 0),
    longestSeconds: transports.reduce((m, t) => Math.max(m, t.seconds), 0),
    resourceHours: transports.reduce((sum, t) => sum + ((t.res[0] + t.res[1] + t.res[2]) * t.seconds) / 3600, 0),
  };
}
