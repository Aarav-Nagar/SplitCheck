import {test} from 'node:test';
import assert from 'node:assert/strict';
import {score, sweep, summarize} from '../engine.mjs';
import {load} from '../source.mjs';
import {windowMap, byLength, extremes, parseCsv, halfSplit, realityNull, blockBootstrap} from '../map.mjs';

const {dates, paths, primary} = load();
const map = windowMap(paths.map(([, a, b]) => [a, b]));
const at = (start, end) => start * map.days + end;

// The two-pass score() from the original engine, window by window.
function direct(start, end) {
  const gaps = paths.map(([, a, b]) => score(b, start, end).sharpe - score(a, start, end).sharpe);
  return {gap: gaps.reduce((s, g) => s + g, 0) / gaps.length,
    mps: gaps.filter(g => g >= 1e-12).length, ann: gaps.filter(g => g <= -1e-12).length};
}

test('map matches score() on 2,000 random windows and the named ones', () => {
  let seed = 20260728;
  const random = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const windows = [[0, 1256], [0, 251], [0, 21], [1235, 1256], [300, 1256]];
  while (windows.length < 2000) {
    const start = random(map.days - 21);
    windows.push([start, start + 21 + random(map.days - 21 - start)]);
  }
  for (const [start, end] of windows) {
    const want = direct(start, end), i = at(start, end);
    assert.ok(Math.abs(map.gap[i] - want.gap) < 1e-9, start + '-' + end);
    assert.deepEqual([map.mps[i], map.ann[i]], [want.mps, want.ann], start + '-' + end);
  }
  assert.ok(Math.abs(map.gap[at(0, 1256)] - primary.mean_difference) < 1e-10);
});

test('per-seed win counts and sums match the existing sweep at every length', () => {
  const rows = summarize(paths.map(([, a, b]) => sweep([a, b])));
  let windows = 0;
  for (const row of rows) {
    let mps = 0, ann = 0, sum = 0;
    for (let start = 0; start + row.steps < map.days; start++) {
      const i = at(start, start + row.steps);
      windows++; mps += map.mps[i]; ann += map.ann[i]; sum += map.gap[i] * map.seeds;
    }
    assert.deepEqual([mps, ann], [row.positive, row.negative], 'length ' + row.steps);
    assert.ok(Math.abs(sum - row.sum) < 1e-7);
  }
  assert.equal(windows, 764466);
});

test('ten-seed-mean totals and the longest and strongest window for each side', () => {
  const rows = byLength(map);
  assert.equal(rows.reduce((s, r) => s + r.count, 0), 764466);
  assert.equal(rows.reduce((s, r) => s + r.mps, 0), 148462);
  const mps = extremes(map, 1), ann = extremes(map, -1);
  assert.deepEqual([ann.longest.start, ann.longest.end], [0, 1256]);
  assert.deepEqual([dates[mps.longest.start], dates[mps.longest.end]], ['2020-03-12', '2023-12-28']);
  for (const [side, found] of [[1, mps], [-1, ann]]) {
    for (let start = 0; start < map.days; start++) for (let end = start + 21; end < map.days; end++) {
      const lead = side * map.gap[at(start, end)];
      assert.ok(!(lead > found.strongest.lead));
      assert.ok(!(lead >= 1e-12 && end - start > found.longest.steps));
    }
  }
});

test('flat paths stay unranked instead of being coloured', () => {
  const flat = windowMap([[[1, 1, 1, 1], [1, 2, 3, 5]]], 2);
  assert.ok(Number.isNaN(flat.gap[2]));
  assert.deepEqual([flat.mps[2], flat.ann[2]], [0, 0]);
  assert.throws(() => windowMap([[[1, 2], [1, 2, 3]]], 1));
});

test('reads a two-column or dated CSV and explains what is wrong', () => {
  const body = (row, n = 50) => Array.from({length: n}, (_, i) => row(i)).join('\r\n');
  const dated = parseCsv('date,alpha,beta\n' + body(i => `d${i},${100 + i},${90 + i}`));
  assert.deepEqual([dated.names, dated.dates[0], dated.values[1][49]], [['alpha', 'beta'], 'd0', 139]);
  assert.deepEqual(parseCsv(body(i => `${i + 1},2`)).names, ['Column 1', 'Column 2']);
  assert.throws(() => parseCsv('d,a,b\n' + body(i => `${2030 - i}-01-02,1,2`)), /oldest day first/);
  assert.throws(() => parseCsv(body(() => '2020-01-02,1,2')), /does not come after/);
  assert.throws(() => parseCsv(''), /empty/);
  assert.throws(() => parseCsv('a,b\n1,2'), /At least 40/);
  assert.throws(() => parseCsv(body(() => '1,2,3,4')), /4 columns/);
  assert.throws(() => parseCsv(body(i => i === 7 ? '1,-2' : '1,2')), /Line 8/);
  assert.throws(() => parseCsv(body(() => '1,2', 3001)), /limit is 3000/);
});

test('blockBootstrap and halfSplit recover interval, White Reality Check p-value, and Simpson reversal', () => {
  const bestStart = extremes(map, 1).longest.start;
  const len = 956;
  const nd = realityNull(paths.map(([, a, b]) => [a, b]), len, { draws: 120 });
  const bb = blockBootstrap(paths.map(([, a, b]) => [a, b]), bestStart, bestStart + len, nd, { draws: 200 });
  const hs = halfSplit(paths.map(([, a, b]) => [a, b]), bestStart, bestStart + len);
  assert.ok(Math.abs(bb.obs - map.gap[at(bestStart, bestStart + len)]) < 1e-9);
  assert.ok(bb.ci[0] < 0 && bb.ci[1] > 0);
  assert.ok(bb.cherryPickP > 0.5);
  assert.ok(hs.first < 0 && hs.second < 0);
});
