// core/time-math.js — PURE functions, no DOM, no globals (DESIGN.md §2/§3).
// This is the correctness-critical heart of the tool, unit-tested in test/.

/**
 * Send time = arrival − travel duration. Both in epoch ms.
 * @param {number} arrivalMs
 * @param {number} durationMs
 * @returns {number}
 */
export function sendTimeMs(arrivalMs, durationMs) {
  return arrivalMs - durationMs;
}

/**
 * Bar fill within the current second, aligned to a target millisecond.
 * 0ms distance → 100%, 999ms distance → ~0%. Mirrors the original's
 * ((servertime - msGoal) % 1000) / 10, but as a clamped 0..100.
 * @param {number} serverNowMs
 * @param {number} msGoal  target millisecond within the second (0..999)
 * @returns {number} 0..100
 */
export function barFillPercent(serverNowMs, msGoal) {
  const within = (((serverNowMs - msGoal) % 1000) + 1000) % 1000; // 0..999, never negative
  return within / 10;
}

/**
 * Is the current moment inside the 1-second "click now" window before send?
 * @param {number} serverNowMs
 * @param {number} sendMs  the effective send instant (arrival − duration + offsets)
 * @returns {boolean}
 */
export function isInGreenWindow(serverNowMs, sendMs) {
  return serverNowMs > sendMs - 1000 && serverNowMs <= sendMs;
}

/**
 * Bar view-model: everything the renderer needs to paint the bar, computed here so
 * renderers stay logic-free (DESIGN.md §7). `late`: the send moment has passed, this
 * target can no longer be reached (painted red, never the orange of "waiting").
 * @param {number} serverNowMs
 * @param {number|null} sendMs  null when no target is set
 * @param {number} msGoal
 * @returns {{ percent:number, state:'waiting'|'ready'|'late'|'idle', targetPct:number }}
 */
export function barViewModel(serverNowMs, sendMs, msGoal) {
  const percent = barFillPercent(serverNowMs, msGoal);
  const targetPct = 100; // the goal is always "full"; renderers may draw a marker here
  if (sendMs == null || Number.isNaN(sendMs)) return { percent, state: 'idle', targetPct };
  if (serverNowMs > sendMs) return { percent, state: 'late', targetPct };
  return { percent, state: isInGreenWindow(serverNowMs, sendMs) ? 'ready' : 'waiting', targetPct };
}

const pad2 = (n) => String(n).padStart(2, '0');
/** Millisecond-of-second (0..999) of an epoch-ms instant. */
export function msPart(ms) {
  return (((Math.floor(ms) % 1000) + 1000) % 1000);
}

// SERVER WALL CLOCK. TW shows every time in the server's timezone: epoch + server_utc_diff,
// read as UTC fields (game.js getTimeString / date()). The browser's own timezone never
// counts: a Dutch player (UTC+1) on a UTC server must see and type TW's times. `offsetMs` is
// server_utc_diff in ms; every function here formats/parses wall time with UTC getters.

/** The server's wall clock for an instant, as a Date read with UTC getters. */
const wall = (ms, offsetMs) => new Date(ms + offsetMs);

/** Format the DATE segment of an instant as `yyyy-mm-dd` (ISO, large→small), server time. */
export function formatDatePart(ms, offsetMs = 0) {
  const d = wall(ms, offsetMs);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Format the TIME segment of an instant as 24h `HH:MM:SS`, server time. */
export function formatTimePart(ms, offsetMs = 0) {
  const d = wall(ms, offsetMs);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

/** Format an instant as a live clock `HH:MM:SS.mmm` (for the bar), server time. */
export function formatClock(ms, offsetMs = 0) {
  return `${formatTimePart(ms, offsetMs)}.${String(msPart(ms)).padStart(3, '0')}`;
}

/**
 * The planner / off-pack hand-off (§11): off-pack writes `arrivalTimestamp` as
 * `new Date("yyyy-mm-dd HH:MM:SS").getTime()` (off-pack.js:952) — the SERVER's wall time
 * read in the BROWSER's timezone. The arrival it means: shift it back from the browser's
 * zone to the server's. Same zone (e.g. a Dutch player on .nl) → unchanged.
 * @param {number} ts                  arrivalTimestamp (epoch ms, browser-local encoding)
 * @param {number} browserTzOffsetMin  `new Date(ts).getTimezoneOffset()` (UTC+1 → -60)
 * @param {number} offsetMs            server_utc_diff in ms
 * @returns {number} epoch ms
 */
export function plannerArrivalMs(ts, browserTzOffsetMin, offsetMs) {
  return ts - browserTzOffsetMin * 60_000 - offsetMs;
}

/**
 * The arrival an off-pack / planner link asks for: `arrivalTimestamp` on the page that
 * opened the confirm screen (its referrer), decoded with `plannerArrivalMs`. null without one.
 * @param {string} referrer  document.referrer
 * @param {number} offsetMs  server_utc_diff in ms
 * @param {(ts: number) => number} [tzOffsetMinAt]  the browser's getTimezoneOffset at ts
 * @returns {number|null}
 */
export function linkArrivalMs(referrer, offsetMs, tzOffsetMinAt = (ts) => new Date(ts).getTimezoneOffset()) {
  const ts = parseInt(new URLSearchParams(String(referrer).split('?')[1] || '').get('arrivalTimestamp') || '', 10);
  return ts > 0 ? plannerArrivalMs(ts, tzOffsetMinAt(ts), offsetMs) : null;
}

/**
 * Extract the three snipe segments from an arbitrary string (for smart paste). Any part
 * that isn't present comes back `null`, so the caller keeps the existing segment value.
 * Handles 24h and AM/PM, `.mmm`/`:mmm` ms, and dd-mm-yyyy / dd.mm.yyyy / yyyy-mm-dd dates.
 * @param {string} str
 * @returns {{ date: string|null, time: string|null, ms: number|null }}
 */
export function parseSnipeParts(str) {
  const out = { date: /** @type {string|null} */ (null), time: /** @type {string|null} */ (null), ms: /** @type {number|null} */ (null) };
  if (typeof str !== 'string') return out;
  const s = str.trim();
  if (!s) return out;

  const tm = s.match(/(\d{1,2}):(\d{2}):(\d{2})(?:[.:](\d{1,3}))?\s*(am|pm)?/i);
  if (tm) {
    let H = Number(tm[1]);
    const M = Number(tm[2]);
    const S = Number(tm[3]);
    const ap = tm[5]?.toLowerCase();
    if (ap === 'pm' && H < 12) H += 12;
    if (ap === 'am' && H === 12) H = 0;
    if (H <= 23 && M <= 59 && S <= 59) {
      out.time = `${pad2(H)}:${pad2(M)}:${pad2(S)}`;
      if (tm[4] != null) out.ms = Number(tm[4].padEnd(3, '0'));
    }
  }

  const iso = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  const eu = s.match(/(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})/);
  if (iso) {
    out.date = `${iso[1]}-${pad2(Number(iso[2]))}-${pad2(Number(iso[3]))}`;
  } else if (eu) {
    let y = Number(eu[3]);
    if (y < 100) y += 2000;
    out.date = `${y}-${pad2(Number(eu[2]))}-${pad2(Number(eu[1]))}`;
  }
  return out;
}

/**
 * Combine the three segments (server wall time) into an arrival instant (epoch ms,
 * ms-precise). Empty date → today, rolling to tomorrow if the time already passed. Returns
 * null if the time segment is missing/invalid.
 * @param {{ date?: string, time?: string, ms?: string|number }} parts
 * @param {{ nowMs: number, offsetMs?: number }} ctx  offsetMs: server_utc_diff in ms
 * @returns {number|null}
 */
export function partsToArrivalMs(parts, ctx) {
  const offsetMs = ctx.offsetMs ?? 0;
  const timeStr = String(parts.time ?? '').trim();
  const tm = timeStr.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (!tm) return null;
  const H = Number(tm[1]);
  const M = Number(tm[2]);
  const S = Number(tm[3]);
  if (H > 23 || M > 59 || S > 59) return null;

  let msNum = parseInt(String(parts.ms ?? 0), 10);
  if (!Number.isFinite(msNum)) msNum = 0;
  msNum = Math.min(999, Math.max(0, msNum));

  const dateStr = String(parts.date ?? '').trim();
  if (dateStr) {
    const eu = dateStr.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})$/);
    const iso = dateStr.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
    let y;
    let mo;
    let d;
    if (eu) {
      d = Number(eu[1]);
      mo = Number(eu[2]);
      y = Number(eu[3]);
      if (y < 100) y += 2000;
    } else if (iso) {
      y = Number(iso[1]);
      mo = Number(iso[2]);
      d = Number(iso[3]);
    } else {
      return null;
    }
    const at = Date.UTC(y, mo - 1, d, H, M, S, msNum) - offsetMs;
    return Number.isNaN(at) ? null : at;
  }

  // No date → today (server's day), rolling to tomorrow if already passed.
  const ref = wall(ctx.nowMs, offsetMs);
  const at = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate(), H, M, S, msNum) - offsetMs;
  return at <= ctx.nowMs ? at + 24 * 3600 * 1000 : at;
}

/**
 * Tab-title countdown: coarse `Xm` / `HhMm` when more than 2 min out (per-second updates
 * aren't useful that far away and get throttled in a background tab anyway), switching to
 * precise `M:SS` inside the last 2 minutes.
 * @param {number} ms
 * @returns {string}
 */
export function formatTabCountdown(ms) {
  // ceil, not floor: during the final second there's still ~1s to wait, so it should read
  // "1", reaching 0 only exactly at send — never a premature "0" while you're still waiting.
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s <= 120) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const totalMin = Math.floor(s / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  return m > 0 ? `${h}h${m}m` : `${h}h`;
}

/**
 * Format a positive duration (ms) as a countdown: `H:MM:SS`, or `MM:SS` under an hour.
 * Negatives clamp to 0. Used for the tab-title "Send in: …" countdown.
 * @param {number} ms
 * @returns {string}
 */
export function formatDuration(ms) {
  // ceil so the last second reads "1", reaching 0 only exactly at the target (see above).
  let s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  s %= 3600;
  const m = Math.floor(s / 60);
  const sec = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}
