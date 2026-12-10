// Support as TW BBCode, plain lines (no table, no population): one group = a line per
// village; all shown = per group its units, then its villages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSupport } from '../../src/troop-overview/core/parse-units.js';
import { groupStacks } from '../../src/troop-overview/core/troops.js';
import { shareGroup, shareAll } from '../../src/troop-overview/core/share.js';
import { makeTranslator } from '../../src/troop-overview/core/i18n.js';

const away = parseSupport(readFileSync(new URL('../fixtures/troop-overview/away-detail.html', import.meta.url), 'utf8'));
const units = away.units;
const own = new Map(away.entries.map(([id, e]) => [id, e.village]));
const stacks = away.entries.flatMap(([, e]) => e.stacks);
const t = makeTranslator('en');
const opts = (by, dir = 'out') => ({ units, dir, by, own, t });
const groups = (by) => groupStacks(stacks, { by, units, own }).groups;

test('shareGroup by player: title with player + tribe, a line per village with only the units it holds, a total', () => {
  const g = groups('player').find((x) => x.label === 'Player C');
  assert.equal(shareGroup(g, opts('player')), [
    '[b]My support at [player]Player C[/player] [ally]TB[/ally][/b] (2 villages)',
    '[coord]658|314[/coord] — 410 [unit]spear[/unit] 425 [unit]sword[/unit]',
    '[coord]656|312[/coord] — 240 [unit]spear[/unit] 254 [unit]sword[/unit]',
    '[b]Total:[/b] 650 [unit]spear[/unit] 679 [unit]sword[/unit]',
  ].join('\n'));
});

test('shareGroup by tribe: each village with its player (not the tribe again); one village -> no total line', () => {
  const tb = shareGroup(groups('tribe').find((x) => x.label === 'TB'), opts('tribe'));
  assert.ok(tb.includes('\n[coord]638|298[/coord] [player]Player B[/player] — 132 [unit]spear[/unit] 133 [unit]sword[/unit]\n'), tb);
  const one = shareGroup(groups('village')[0], opts('village'));
  assert.ok(!one.includes('Total'), one);
  assert.ok(one.endsWith('(1 village)\n' + one.split('\n')[1]));
});

test('shareGroup by own village: "sent from" / "in my village", not "at"', () => {
  const g = groups('own')[0];
  assert.ok(shareGroup(g, opts('own')).startsWith('[b]My support sent from [coord]640|219[/coord][/b]'));
  assert.ok(shareGroup(g, opts('own', 'in')).startsWith('[b]Support in my village [coord]640|219[/coord][/b]'));
});

test('shareAll: per group (in the order shown) its units, then its villages; the total at the end', () => {
  assert.equal(shareAll(groups('player'), opts('player')), [
    '[b]My support[/b] (6 villages)',
    '[b][player]Player C[/player] [ally]TB[/ally][/b] — 650 [unit]spear[/unit] 679 [unit]sword[/unit]',
    '[coord]658|314[/coord], [coord]656|312[/coord]',
    '[b][player]Player A[/player] [ally]TA[/ally][/b] — 485 [unit]spear[/unit] 502 [unit]sword[/unit]',
    '[coord]582|299[/coord]',
    '[b][player]Player D[/player] [ally]TC[/ally][/b] — 411 [unit]spear[/unit] 426 [unit]sword[/unit]',
    '[coord]691|317[/coord]',
    '[b]Your own villages[/b] — 150 [unit]spy[/unit]',
    '[coord]643|207[/coord]',
    '[b][player]Player B[/player] [ally]TB[/ally][/b] — 132 [unit]spear[/unit] 133 [unit]sword[/unit]',
    '[coord]638|298[/coord]',
    '[b]Total:[/b] 1.678 [unit]spear[/unit] 1.740 [unit]sword[/unit] 150 [unit]spy[/unit]',
  ].join('\n'));
  assert.ok(shareAll(groups('player'), opts('player', 'in')).startsWith('[b]Support in my villages[/b]'));
});

test('shareAll grouped by village: one line per village with its player, no village line under it', () => {
  const text = shareAll(groups('village'), opts('village'));
  const lines = text.split('\n');
  assert.equal(lines.length, 1 + groups('village').length + 1);
  assert.ok(lines.slice(1, -1).every((l) => l.startsWith('[b][coord]')), text);
});
