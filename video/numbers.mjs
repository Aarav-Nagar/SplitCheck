// The numbers the narration speaks, computed from the data. node video/numbers.mjs
import {readFileSync} from 'node:fs';
import {load} from '../source.mjs';
import {score, sweep, summarize} from '../engine.mjs';
import {windowMap, byLength, extremes} from '../map.mjs';

const {dates, paths, primary, checks} = load();
const map = windowMap(paths.map(([, a, b]) => [a, b]));
const rows = byLength(map), longest = extremes(map, 1).longest;
const sameLength = rows[longest.steps - 21], at = longest.start * map.days + longest.end;
const year = dates.findLastIndex(d => d.startsWith('2019'));
const benchmark = JSON.parse(readFileSync(new URL('../measurement.json', import.meta.url), 'utf8'));
console.log(JSON.stringify({
  checks,
  windows: rows.reduce((s, r) => s + r.count, 0),
  paired: summarize(paths.map(([, a, b]) => sweep([a, b]))).reduce((s, r) => s + r.count, 0),
  fullGap: -map.gap[map.days - 1], fullAgree: map.ann[map.days - 1],
  yearEnd: year, yearGap: map.gap[year], yearAgree: map.mps[year],
  cherrySteps: longest.steps, cherryGap: longest.lead, cherryAgree: map.mps[at],
  cherryStart: dates[longest.start], cherryAgainst: sameLength.ann, cherryCount: sameLength.count,
  low: primary.paired_seed_bootstrap_95pct_lower, high: primary.paired_seed_bootstrap_95pct_upper,
  workers: benchmark.workers, speedup: benchmark.speedup,
}));
