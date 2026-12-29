// The map of every window: for each start and end day, the ten-seed mean
// MPS-minus-ANN Sharpe and how many seeds put each model ahead. Same Welford
// recurrence and initial zero return as sweep() in engine.mjs, but kept per
// window instead of summed by length. Self-contained so build.mjs can copy it
// into the classic script that also runs inside a Web Worker and from file://.

// pairs: one [annValues, mpsValues] per seed. Cell (start, end) is at
// start * days + end. Cells shorter than `min` steps, or where any seed has a
// flat path, stay NaN.
export function windowMap(pairs, min = 21) {
  const days = pairs[0][0].length;
  if (!Number.isInteger(min) || min < 1 || min >= days ||
      pairs.some(([a, b]) => a.length !== days || b.length !== days))
    throw Error('Invalid pairs or minimum length');
  const gap = new Float64Array(days * days).fill(NaN);
  const mps = new Uint8Array(days * days), ann = new Uint8Array(days * days);
  const root = Math.sqrt(252), seeds = pairs.length;
  const returns = pairs.map(([a, b]) => [a, b].map(path => {
    const out = new Float64Array(days);
    for (let i = 1; i < days; i++) {
      if (!(path[i] > 0 && path[i - 1] > 0 && Number.isFinite(path[i]))) throw Error('Invalid account value');
      out[i] = path[i] / path[i - 1] - 1;
    }
    return out;
  }));
  const sum = new Float64Array(days), used = new Uint8Array(days);
  for (let start = 0; start < days - min; start++) {
    sum.fill(0); used.fill(0);
    const row = start * days;
    for (let seed = 0; seed < seeds; seed++) {
      const x = returns[seed][0], y = returns[seed][1];
      let am = 0, bm = 0, a2 = 0, b2 = 0;
      for (let end = start + 1; end < days; end++) {
        const steps = end - start, a = x[end], b = y[end];
        const da = a - am, db = b - bm;
        am += da / (steps + 1);
        bm += db / (steps + 1);
        a2 += da * (a - am);
        b2 += db * (b - bm);
        if (steps < min || !(a2 > 0 && b2 > 0)) continue;
        const delta = root * (bm / Math.sqrt(b2 / steps) - am / Math.sqrt(a2 / steps));
        sum[end] += delta;
        used[end]++;
        if (delta >= 1e-12) mps[row + end]++;
        else if (delta <= -1e-12) ann[row + end]++;
      }
    }
    for (let end = start + min; end < days; end++)
      if (used[end] === seeds) gap[row + end] = sum[end] / seeds;
  }
  return {days, min, seeds, gap, mps, ann};
}

// Totals by window length (in daily steps) using the ten-seed mean: how many
// windows each model wins. This is a different count from sweep(), which counts
// every seed's comparison separately.
export function byLength(map) {
  const {days, min, gap} = map, rows = [];
  for (let steps = min; steps < days; steps++) {
    const row = {steps, mps: 0, ann: 0, ties: 0, count: 0};
    for (let start = 0; start + steps < days; start++) {
      const g = gap[start * days + start + steps];
      if (Number.isNaN(g)) continue;
      row.count++;
      if (g >= 1e-12) row.mps++; else if (g <= -1e-12) row.ann++; else row.ties++;
    }
    rows.push(row);
  }
  return rows;
}

// side: 1 for MPS, -1 for ANN. `longest` is the longest window that side wins
// (ties in length broken by the larger lead); `strongest` is its largest lead.
export function extremes(map, side) {
  const {days, min, gap} = map;
  let longest = null, strongest = null;
  for (let start = 0; start + min < days; start++) {
    for (let end = start + min; end < days; end++) {
      const lead = side * gap[start * days + end];
      if (!(lead >= 1e-12)) continue;
      const steps = end - start;
      if (!longest || steps > longest.steps || (steps === longest.steps && lead > longest.lead))
        longest = {start, end, steps, lead};
      if (!strongest || lead > strongest.lead) strongest = {start, end, steps, lead};
    }
  }
  return {longest, strongest};
}

// Two columns of daily values (and an optional date column first) from a CSV.
export function parseCsv(text, {minRows = 40, maxRows = 3000} = {}) {
  if (text.length > 2e6) throw Error('That file is over 2 MB. Keep a date and two value columns, at most ' + maxRows + ' rows.');
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
    .map((line, i) => ({number: i + 1, cells: line.split(',').map(c => c.trim().replace(/^"(.*)"$/, '$1'))}))
    .filter(line => line.cells.some(c => c !== ''));
  if (!lines.length) throw Error('The file is empty.');
  const width = lines[0].cells.length;
  if (width !== 2 && width !== 3)
    throw Error('Found ' + width + ' columns. Use two value columns, or a date column and then two value columns.');
  const isNumber = c => c !== '' && Number.isFinite(Number(c));
  const header = lines[0].cells.slice(-2).every(c => !isNumber(c)) ? lines.shift().cells : null;
  if (lines.length < minRows) throw Error('Found ' + lines.length + ' rows of values. At least ' + minRows + ' days are needed.');
  if (lines.length > maxRows) throw Error('Found ' + lines.length + ' rows. The limit is ' + maxRows + ', because memory grows with the square of the row count.');
  const dates = [], values = [[], []];
  for (const {number, cells} of lines) {
    if (cells.length !== width) throw Error('Line ' + number + ' has ' + cells.length + ' columns, not ' + width + '.');
    cells.slice(-2).forEach((cell, k) => {
      if (!isNumber(cell) || !(Number(cell) > 0))
        throw Error('Line ' + number + ': "' + cell.slice(0, 20) + '" is not a positive number. Use account values or prices, not returns, without thousands separators.');
      values[k].push(Number(cell));
    });
    if (width === 3) {
      const date = cells[0].slice(0, 24), previous = dates.at(-1);
      if (/^\d{4}-\d\d-\d\d/.test(date) && /^\d{4}-\d\d-\d\d/.test(previous ?? '') && date <= previous)
        throw Error('Line ' + number + ': ' + date + ' does not come after ' + previous + '. Put the oldest day first, one row per date.');
      dates.push(date);
    }
  }
  const names = header ? header.slice(-2).map(n => n.slice(0, 32) || 'Column') : ['Column 1', 'Column 2'];
  return {names, dates: width === 3 ? dates : values[0].map((_, i) => 'day ' + (i + 1)), values};
}

// First-half vs second-half out-of-sample split consistency within [start, end].
export function halfSplit(pairs, start, end) {
  const len = end - start;
  if (len < 42) return null;
  const mid = start + Math.floor(len / 2);
  const sh = (arr, s, e) => {
    const n = e - s;
    let sum = 0;
    for (let i = s + 1; i <= e; i++) sum += arr[i] / arr[i - 1] - 1;
    const mean = sum / (n + 1);
    let ss = mean * mean;
    for (let i = s + 1; i <= e; i++) { const d = (arr[i] / arr[i - 1] - 1) - mean; ss += d * d; }
    return ss > 0 ? Math.sqrt(252) * mean / Math.sqrt(ss / n) : NaN;
  };
  let first = 0, second = 0;
  for (const [a, b] of pairs) {
    first += sh(b, start, mid) - sh(a, start, mid);
    second += sh(b, mid, end) - sh(a, mid, end);
  }
  return { first: first / pairs.length, second: second / pairs.length, mid };
}

// Cached full-series circular 21-day block bootstrap null distribution of max |Sharpe gap| over all windows of length len (White's Reality Check).
export function realityNull(pairs, len, { block = 21, draws = 240, seed = 20261228 } = {}) {
  const days = pairs[0][0].length, seeds = pairs.length;
  const retA = [], retB = [];
  let diffSum = 0;
  for (let s = 0; s < seeds; s++) {
    const a = pairs[s][0], b = pairs[s][1];
    const ra = new Float64Array(days), rb = new Float64Array(days);
    for (let i = 1; i < days; i++) {
      ra[i] = a[i] / a[i - 1] - 1; rb[i] = b[i] / b[i - 1] - 1;
      diffSum += rb[i] - ra[i];
    }
    retA.push(ra); retB.push(rb);
  }
  const meanDiff = diffSum / (seeds * (days - 1));
  let rng = seed;
  const rand = n => { rng = (rng * 16807) % 2147483647; return rng % n; };
  const simMax = new Float64Array(draws);
  const fullBlocks = Math.ceil((days - 1) / block), maxWins = days - len;
  const simA = Array.from({ length: seeds }, () => new Float64Array(days));
  const simB = Array.from({ length: seeds }, () => new Float64Array(days));
  const pSumA = new Float64Array(days), pSqA = new Float64Array(days);
  const pSumB = new Float64Array(days), pSqB = new Float64Array(days);
  for (let d = 0; d < draws; d++) {
    const starts = Array.from({ length: fullBlocks }, () => 1 + rand(days - 1));
    let k = 1;
    for (const b0 of starts) {
      for (let j = 0; j < block && k < days; j++, k++) {
        const src = 1 + ((b0 - 1 + j) % (days - 1));
        for (let s = 0; s < seeds; s++) {
          const centeredDiff = retB[s][src] - retA[s][src] - meanDiff;
          simA[s][k] = retA[s][src];
          simB[s][k] = retA[s][src] + centeredDiff;
        }
      }
    }
    const winGaps = new Float64Array(maxWins);
    for (let s = 0; s < seeds; s++) {
      const a = simA[s], b = simB[s];
      for (let i = 1; i < days; i++) {
        pSumA[i] = pSumA[i - 1] + a[i]; pSqA[i] = pSqA[i - 1] + a[i] * a[i];
        pSumB[i] = pSumB[i - 1] + b[i]; pSqB[i] = pSqB[i - 1] + b[i] * b[i];
      }
      for (let st = 0; st < maxWins; st++) {
        const en = st + len;
        const sa = pSumA[en] - pSumA[st], qa = pSqA[en] - pSqA[st];
        const sb = pSumB[en] - pSumB[st], qb = pSqB[en] - pSqB[st];
        const ma = sa / (len + 1), mb = sb / (len + 1);
        const va = (qa - 2 * ma * sa + (len + 1) * ma * ma) / len;
        const vb = (qb - 2 * mb * sb + (len + 1) * mb * mb) / len;
        if (va > 0 && vb > 0) winGaps[st] += Math.sqrt(252) * (mb / Math.sqrt(vb) - ma / Math.sqrt(va));
      }
    }
    let mx = 0;
    for (let st = 0; st < maxWins; st++) {
      const g = Math.abs(winGaps[st] / seeds);
      if (g > mx) mx = g;
    }
    simMax[d] = mx;
  }
  return Array.from(simMax);
}

// Within-window 21-day circular block bootstrap CI + p-value (paired across all 10 seeds simultaneously).
export function blockBootstrap(pairs, start, end, nullDist = null, { block = 21, draws = 300, seed = 20261229 } = {}) {
  const len = end - start, seeds = pairs.length;
  const retA = [], retB = [];
  for (let s = 0; s < seeds; s++) {
    const a = pairs[s][0], b = pairs[s][1];
    const ra = new Float64Array(len + 1), rb = new Float64Array(len + 1);
    for (let i = 1; i <= len; i++) {
      ra[i] = a[start + i] / a[start + i - 1] - 1;
      rb[i] = b[start + i] / b[start + i - 1] - 1;
    }
    retA.push(ra); retB.push(rb);
  }
  const sharpe = (r) => {
    let sum = 0;
    for (let i = 1; i <= len; i++) sum += r[i];
    const mean = sum / (len + 1);
    let ss = mean * mean;
    for (let i = 1; i <= len; i++) { const d = r[i] - mean; ss += d * d; }
    return ss > 0 ? Math.sqrt(252) * mean / Math.sqrt(ss / len) : NaN;
  };
  let obs = 0;
  for (let s = 0; s < seeds; s++) obs += sharpe(retB[s]) - sharpe(retA[s]);
  obs /= seeds;
  let rng = seed;
  const rand = n => { rng = (rng * 16807) % 2147483647; return rng % n; };
  const wGaps = new Float64Array(draws), blocksNeeded = Math.ceil(len / block);
  const tmpA = new Float64Array(len + 1), tmpB = new Float64Array(len + 1);
  for (let d = 0; d < draws; d++) {
    const starts = Array.from({ length: blocksNeeded }, () => rand(len));
    let tot = 0;
    for (let s = 0; s < seeds; s++) {
      const ra = retA[s], rb = retB[s];
      let k = 1;
      for (const b0 of starts) {
        for (let j = 0; j < block && k <= len; j++, k++) {
          const idx = 1 + ((b0 + j) % len);
          tmpA[k] = ra[idx]; tmpB[k] = rb[idx];
        }
      }
      tot += sharpe(tmpB) - sharpe(tmpA);
    }
    wGaps[d] = tot / seeds;
  }
  const sorted = [...wGaps].sort((a, b) => a - b);
  const ci = [sorted[Math.floor(0.025 * draws)], sorted[Math.floor(0.975 * draws)]];
  const le0 = wGaps.filter(g => g <= 0).length, ge0 = wGaps.filter(g => g >= 0).length;
  const pointP = Math.min(1, (2 * Math.min(le0, ge0) + 1) / (draws + 1));
  const cherryPickP = nullDist && nullDist.length
    ? (nullDist.filter(v => v >= Math.abs(obs)).length + 1) / (nullDist.length + 1) : null;
  return { obs, ci, pointP, cherryPickP };
}
