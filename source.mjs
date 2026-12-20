import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {strict as assert} from 'node:assert';
import {labels, score} from './engine.mjs';

const hashes = {
  'equity_curves.csv': '8f4726c2099edf13fe6835326710ac036a8bd41a9da438ffd90c060426f1f261',
  'ppo_backtest_metrics.csv': 'bed5ec180950663179690c8733c90b70b2d523c4096d40b8a0dbddb3615ab30b',
  'primary_inference.json': '8e224a2a50b9252507745634cc8156090f6cb497f66964993923252d6b10e550',
};
function raw(file) {
  const text = readFileSync(new URL('./data/' + file, import.meta.url),'utf8');
  assert.equal(createHash('sha256').update(text).digest('hex'), hashes[file], file);
  return text;
}
// Both pinned tables use unquoted fields without embedded commas.
function rows(file) {
  const lines = raw(file).trimEnd().split('\n');
  const header = lines.shift().split(',');
  return lines.map(line => {
    const values = line.split(',');
    assert.equal(values.length, header.length);
    return Object.fromEntries(header.map((field,i) => [field,values[i]]));
  });
}

export function load() {
  const groups = Array.from({length:10},()=>labels.map(()=>({dates:[],values:[]})));
  const get = row => {
    if (row.condition === 'Equal-weight buy-and-hold' && row.seed === '-1') return;
    const group = groups[Number(row.seed)]?.[labels.indexOf(row.condition)];
    assert.ok(group, 'Unknown seed or condition');
    return group;
  };
  for (const row of rows('equity_curves.csv')) {
    const group = get(row);
    if (!group) continue;
    assert.ok(!group.dates.length || row.date > group.dates.at(-1));
    group.dates.push(row.date);
    group.values.push(Number(row.account_value));
  }
  const dates = groups[0][0].dates;
  assert.equal(dates.length, 1257);
  const paths = groups.map(seed=>seed.map(group=>{
    assert.deepEqual(group.dates,dates);
    return group.values;
  }));
  let checks = 0, worstError = 0;
  for (const row of rows('ppo_backtest_metrics.csv')) {
    const group = get(row);
    if (!group) continue;
    assert.ok(!group.checked);
    group.checked = true;
    for (const [key,value] of Object.entries(score(group.values))) {
      const error = Math.abs(value - Number(row[key]));
      assert.ok(value !== null && error < 1e-10, row.condition + '/' + row.seed + '/' + key);
      worstError = Math.max(worstError, error);
      checks++;
    }
  }
  assert.equal(checks, 150);
  const primary = JSON.parse(raw('primary_inference.json'));
  const gaps = paths.map(([,a,b])=>score(b).sharpe-score(a).sharpe);
  assert.ok(Math.abs(gaps.reduce((a,b)=>a+b,0)/10 - primary.mean_difference)<1e-10);
  assert.equal(gaps.filter(x=>x>0).length,primary.positive_seeds);
  return {dates,paths,primary,checks,worstError};
}
