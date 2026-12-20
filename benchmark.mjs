import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {cpus, availableParallelism, platform, arch} from 'node:os';
import {performance} from 'node:perf_hooks';
import {writeFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {sweep, summarize} from './engine.mjs';
import {load} from './source.mjs';

const n = Number(process.argv[2] ?? Math.min(5,availableParallelism()));
if (!Number.isInteger(n) || n < 1 || n > 10) throw Error('Choose 1 to 10 workers.');
const {paths,checks,worstError} = load();
const jobs = paths.map(([,a,b],i)=>({i,pair:[Float64Array.from(a),Float64Array.from(b)]}));
const runSerial = ()=>jobs.map(job=>sweep(job.pair));
const workers = Array.from({length:n},()=>new Worker(new URL('./worker.mjs',import.meta.url)));
const runParallel = async () => {
  const groups = await Promise.all(workers.map(async (worker,j)=>{
    const done = once(worker,'message');
    worker.postMessage(jobs.filter(job=>job.i%n===j));
    return (await done)[0];
  }));
  return groups.flat().sort((a,b)=>a.i-b.i).map(job=>job.result);
};
const median = numbers=>[...numbers].sort((a,b)=>a-b)[Math.floor(numbers.length/2)];
try {
  const reference = runSerial();
  const rows = summarize(reference);
  assert.deepEqual(await runParallel(),reference);
  const serial=[], parallel=[];
  for (let i=0;i<9;i++) {
    const trials = [[runSerial,serial],[runParallel,parallel]];
    if (i%2) trials.reverse();
    for (const [run,times] of trials) {
      const start=performance.now();
      const result=await run();
      times.push(+(performance.now()-start).toFixed(3));
      assert.deepEqual(result,reference);
    }
  }
  const report = {
    platform:platform(), arch:arch(), cpu:cpus()[0].model.trim(), node:process.version, workers:n,
    pathsVerified:paths.length*3, checks,worstError,
    pairedWindows:rows.reduce((s,r)=>s+r.count,0), horizons:rows.length,
    undefinedWindows:rows.reduce((s,r)=>s+r.missing,0),
    serialMs:serial, parallelMs:parallel, medianSerialMs:median(serial),
    medianParallelMs:median(parallel), speedup:median(serial)/median(parallel),
    method:'Nine alternating warm trials. Worker messaging and result transfer included. Parsing, pool setup, verification and final aggregation excluded.'
  };
  console.log(JSON.stringify(report,null,2));
  if(process.argv.includes('--save')) writeFileSync('measurement.json',JSON.stringify(report,null,2)+'\n');
} finally { await Promise.all(workers.map(w=>w.terminate())); }
