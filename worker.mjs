import {parentPort} from 'node:worker_threads';
import {sweep} from './engine.mjs';
parentPort.on('message', jobs=>parentPort.postMessage(jobs.map(({i,pair})=>({i,result:sweep(pair)}))));
