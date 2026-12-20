import {test} from 'node:test';
import assert from 'node:assert/strict';
import {score, sweep, summarize} from '../engine.mjs';
import {load} from '../source.mjs';

test('matches all five source metrics for every policy and seed',()=>{
  const {checks, dates, worstError} = load();
  assert.equal(checks,150);
  assert.ok(worstError<1e-10);
  assert.deepEqual([dates[0], dates.at(-1)], ['2019-01-02','2023-12-28']);
});

test('tiny hand-computed path, initial zero and a peak-to-trough loss',()=>{
  const s = score([80,100,200,100,130],1,3);
  assert.equal(s.total_return,0);
  assert.equal(s.annual_return,0);
  assert.equal(s.max_drawdown,-0.5);
  // returns 0, +1, -0.5 have sample variance 7/12.
  assert.ok(Math.abs(s.annual_volatility - Math.sqrt(147))<1e-12);
  assert.ok(Math.abs(s.sharpe - Math.sqrt(12))<1e-12);
});

test('does not silently rank flat paths or treat invalid cuts as real data',()=>{
  assert.equal(score([2,2,2]).sharpe,null);
  for (const args of [[[1,2],1,1], [[1,2],-1,0], [[1,2],0,2], [[1,0]], [[1,NaN]]])
    assert.throws(()=>score(...args));
  assert.throws(()=>sweep([[1,2],[1,2,3]],1));
  assert.equal(sweep([[1,1,1],[1,2,3]],1)[0].missing,2);
  assert.equal(sweep([[1,2,4],[2,4,8]],1)[0].ties,2);
});

test('sweep agrees with independent direct scoring for every cut of short paths',()=>{
  const [a,b] = [[3,4,2,3,5,3,6],[4,5,4,3,4,3,5]];
  for (const [i,row] of sweep([a,b],2).entries()) {
    const steps = i+2;
    const deltas = Array.from({length:a.length-steps},(_,j)=>
      score(b,j,j+steps).sharpe-score(a,j,j+steps).sharpe);
    assert.equal(row.positive,deltas.filter(d=>d>1e-12).length);
    assert.equal(row.negative,deltas.filter(d=>d< -1e-12).length);
    assert.ok(Math.abs(row.sum-deltas.reduce((s,d)=>s+d,0))<1e-9);
  }
});

test('counts all paired intervals and reproduces the full-window comparison',()=>{
  const {paths,primary}=load();
  const rows=summarize(paths.map(([,a,b])=>sweep([a,b])));
  assert.equal(rows.length,1236);
  assert.equal(rows.reduce((s,r)=>s+r.count,0),10*1236*1237/2);
  for (const row of rows) {
    assert.equal(row.missing,0);
    assert.equal(row.count,10*(1257-row.steps));
  }
  assert.equal(rows.at(-1).positive,3);
  assert.ok(Math.abs(rows.at(-1).mean-primary.mean_difference)<1e-10);
});
