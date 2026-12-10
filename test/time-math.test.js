import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sendTimeMs,
  barFillPercent,
  isInGreenWindow,
  barViewModel,
  formatDuration,
  formatTabCountdown,
  parseSnipeParts,
  partsToArrivalMs,
  formatDatePart,
  formatTimePart,
  msPart,
  formatClock,
  plannerArrivalMs,
  linkArrivalMs,
} from '../src/core/time-math.js';

test('sendTimeMs subtracts duration', () => {
  assert.equal(sendTimeMs(10_000, 3_000), 7_000);
});

test('barFillPercent: on the goal ms → 0% just after, ~100% just before', () => {
  // exactly at goal → 0 distance → 0%
  assert.equal(barFillPercent(5_000, 0), 0);
  // 1ms before the next goal boundary → 99.9%
  assert.equal(barFillPercent(4_999, 0), 99.9);
});

test('barFillPercent never negative across the second boundary', () => {
  for (let ms = 0; ms < 1000; ms++) {
    const p = barFillPercent(ms, 500);
    assert.ok(p >= 0 && p <= 100, `percent out of range at ${ms}: ${p}`);
  }
});

test('isInGreenWindow: within the 1s before send, inclusive of send', () => {
  assert.equal(isInGreenWindow(9_500, 10_000), true);
  assert.equal(isInGreenWindow(10_000, 10_000), true);
  assert.equal(isInGreenWindow(10_001, 10_000), false); // past
  assert.equal(isInGreenWindow(8_999, 10_000), false); // too early
});

test('barViewModel idle when no target', () => {
  const vm = barViewModel(1234, null, 0);
  assert.equal(vm.state, 'idle');
});

test('barViewModel: waiting, ready in the last second, late once the send moment passed', () => {
  assert.equal(barViewModel(8_000, 10_000, 0).state, 'waiting');
  assert.equal(barViewModel(9_500, 10_000, 0).state, 'ready');
  assert.equal(barViewModel(10_000, 10_000, 0).state, 'ready');
  assert.equal(barViewModel(10_001, 10_000, 0).state, 'late');
});

test('formatDuration: MM:SS under an hour, H:MM:SS over', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(5_000), '00:05');
  assert.equal(formatDuration(65_000), '01:05');
  assert.equal(formatDuration(3_661_000), '1:01:01');
});

test('formatDuration: negative clamps to 0; ceils so the last second shows 1, not 0', () => {
  assert.equal(formatDuration(-5_000), '00:00');
  assert.equal(formatDuration(0), '00:00'); // exactly at target
  assert.equal(formatDuration(1), '00:01'); // any positive remainder → at least 1
  assert.equal(formatDuration(1_000), '00:01');
  assert.equal(formatDuration(1_001), '00:02');
});

test('formatTabCountdown: precise under 2 min, coarse minutes/hours beyond', () => {
  assert.equal(formatTabCountdown(5_000), '0:05');
  assert.equal(formatTabCountdown(65_000), '1:05');
  assert.equal(formatTabCountdown(120_000), '2:00'); // boundary stays precise
  assert.equal(formatTabCountdown(121_000), '2m'); // just over → coarse
  assert.equal(formatTabCountdown(14 * 60_000), '14m');
  assert.equal(formatTabCountdown(3_600_000), '1h'); // exactly an hour, no trailing 0m
  assert.equal(formatTabCountdown(3_661_000), '1h1m');
});

test('parseSnipeParts: time only', () => {
  assert.deepEqual(parseSnipeParts('22:00:00'), { date: null, time: '22:00:00', ms: null });
});

test('parseSnipeParts: time with .ms and :ms', () => {
  assert.deepEqual(parseSnipeParts('15:50:29.838'), { date: null, time: '15:50:29', ms: 838 });
  assert.deepEqual(parseSnipeParts('vandaag om 15:50:29:838'), { date: null, time: '15:50:29', ms: 838 });
});

test('parseSnipeParts: full dates normalize to yyyy-mm-dd', () => {
  assert.equal(parseSnipeParts('2026-08-01 22:00:00').date, '2026-08-01');
  assert.equal(parseSnipeParts('01.08.2026 22:00:00').date, '2026-08-01');
  assert.equal(parseSnipeParts('1-8-26 09:05:03').date, '2026-08-01');
});

test('parseSnipeParts: AM/PM', () => {
  assert.equal(parseSnipeParts('9:52:00 PM').time, '21:52:00');
  assert.equal(parseSnipeParts('12:00:00 AM').time, '00:00:00');
});

test('parseSnipeParts: round-trips formatFull output (yyyy-mm-dd)', () => {
  const p = parseSnipeParts('2026-08-01 21:52:00.234');
  assert.deepEqual(p, { date: '2026-08-01', time: '21:52:00', ms: 234 });
});

test('partsToArrivalMs: date+time+ms → exact instant (server time, UTC server)', () => {
  const got = partsToArrivalMs({ date: '25-12-2026', time: '08:30:00', ms: '500' }, { nowMs: 0 });
  assert.equal(got, Date.UTC(2026, 11, 25, 8, 30, 0, 500));
});

test('partsToArrivalMs: empty date = today, rolls to tomorrow if passed', () => {
  const now = Date.UTC(2026, 7, 1, 15, 0, 0);
  const got = partsToArrivalMs({ date: '', time: '14:00:00', ms: 0 }, { nowMs: now });
  assert.equal(got, Date.UTC(2026, 7, 2, 14, 0, 0)); // tomorrow
  assert.equal(partsToArrivalMs({ time: '16:00:00' }, { nowMs: now }), Date.UTC(2026, 7, 1, 16, 0, 0));
});

test('partsToArrivalMs: typed time is the SERVER\'s, whatever the browser timezone', () => {
  // A server 2 h ahead of UTC: 10:00:00 on its clock is 08:00:00 UTC.
  const h = 3600_000;
  assert.equal(
    partsToArrivalMs({ date: '2026-12-10', time: '10:00:00', ms: 0 }, { nowMs: 0, offsetMs: 2 * h }),
    Date.UTC(2026, 11, 10, 8, 0, 0),
  );
  // "Today" is the server's day: 23:30 UTC is already the 11th on that server.
  const now = Date.UTC(2026, 11, 10, 23, 30, 0);
  assert.equal(
    partsToArrivalMs({ time: '01:00:00' }, { nowMs: now, offsetMs: 2 * h }),
    Date.UTC(2026, 11, 10, 23, 0, 0) + 24 * h, // 01:00 on the 11th already passed → the 12th
  );
});

test('partsToArrivalMs: missing/invalid time → null', () => {
  assert.equal(partsToArrivalMs({ date: '01-08-2026', time: '', ms: 0 }, { nowMs: 0 }), null);
  assert.equal(partsToArrivalMs({ time: '99:00:00' }, { nowMs: 0 }), null);
});

test('partsToArrivalMs: ms clamps to 0..999', () => {
  assert.equal(msPart(partsToArrivalMs({ time: '10:00:00', ms: '5000' }, { nowMs: 0 })), 999);
  assert.equal(msPart(partsToArrivalMs({ time: '10:00:00', ms: '-3' }, { nowMs: 0 })), 0);
});

test('formatDatePart / formatTimePart / msPart (server time, UTC server)', () => {
  const ms = Date.UTC(2026, 7, 1, 21, 52, 3, 234);
  assert.equal(formatDatePart(ms), '2026-08-01');
  assert.equal(formatTimePart(ms), '21:52:03');
  assert.equal(msPart(ms), 234);
});

test('formatClock matches TW\'s server clock on enc1 (server_utc_diff 0, browser UTC+1)', () => {
  // Live read 2026-12-10: Timing.getCurrentServerTime() 1796908214388.8, TW showed 13:10:14.
  assert.equal(formatClock(1796908214388.8, 0), '13:10:14.388');
  // A command row: data-endtime 1796908373 + grey 410 → TW shows "today at 13:12:53:410".
  assert.equal(formatClock(1796908373 * 1000 + 410, 0), '13:12:53.410');
  assert.equal(formatDatePart(1796908373 * 1000, 0), '2026-12-10');
});

test('formatters use the server offset, round-trip through partsToArrivalMs', () => {
  const offsetMs = -5 * 3600_000; // a server 5 h behind UTC
  const ms = Date.UTC(2026, 0, 1, 3, 0, 0, 7); // 22:00 on Dec 31 there
  assert.equal(formatDatePart(ms, offsetMs), '2025-12-31');
  assert.equal(formatTimePart(ms, offsetMs), '22:00:00');
  const back = partsToArrivalMs(
    { date: formatDatePart(ms, offsetMs), time: formatTimePart(ms, offsetMs), ms: msPart(ms) },
    { nowMs: 0, offsetMs },
  );
  assert.equal(back, ms);
});

test('plannerArrivalMs: off-pack\'s browser-local timestamp → the server-time arrival it means', () => {
  // off-pack in a UTC+1 browser, planned "15:00:00" on enc1 (UTC): new Date('… 15:00:00')
  // gives 14:00 UTC. The arrival meant is 15:00 UTC.
  const ts = Date.UTC(2026, 11, 10, 14, 0, 0);
  assert.equal(plannerArrivalMs(ts, -60, 0), Date.UTC(2026, 11, 10, 15, 0, 0));
  assert.equal(formatClock(plannerArrivalMs(ts, -60, 0), 0), '15:00:00.000');
  // Same zone on both sides (Dutch player on .nl in winter): unchanged.
  assert.equal(plannerArrivalMs(ts, -60, 3600_000), ts);
  // Tokyo browser (UTC+9) on a UTC server: "15:00" there is 06:00 UTC → 15:00 UTC.
  assert.equal(plannerArrivalMs(Date.UTC(2026, 11, 10, 6, 0, 0), -540, 0), Date.UTC(2026, 11, 10, 15, 0, 0));
});

test('linkArrivalMs: reads arrivalTimestamp from the referrer and decodes it; none → null', () => {
  const ts = Date.UTC(2026, 11, 10, 13, 54, 0); // off-pack's "14:54:00" in a UTC+1 browser
  const ref = `https://enc1.tribalwars.net/game.php?village=1&screen=place&target=2&arrivalTimestamp=${ts}&template=3`;
  assert.equal(linkArrivalMs(ref, 0, () => -60), Date.UTC(2026, 11, 10, 14, 54, 0));
  assert.equal(linkArrivalMs('https://enc1.tribalwars.net/game.php?screen=place', 0, () => -60), null);
  assert.equal(linkArrivalMs('', 0), null);
  assert.equal(linkArrivalMs('/game.php?arrivalTimestamp=abc', 0), null);
});
