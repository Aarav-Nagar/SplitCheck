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
