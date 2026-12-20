// Re-score frozen policies. The first return in each window is zero, as in
// calculate_metrics() in the source study. Trading days are indexed inclusively.
export const labels = ['Base FinRL', 'ANN signal', 'QINN-MPS signal'];
export const minimumSteps = 21;
const scale = Math.sqrt(252);

export function score(values, start = 0, end = values.length - 1) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 ||
      end >= values.length || start >= end) throw Error('Invalid observation range');
  let sum = 0, peak = values[start], drawdown = 0;
  if (!(peak > 0 && Number.isFinite(peak))) throw Error('Invalid account value');
  const returns = [0];
  for (let i = start + 1; i <= end; i++) {
    const value = values[i];
    if (!(value > 0 && Number.isFinite(value))) throw Error('Invalid account value');
    peak = Math.max(peak, value);
    drawdown = Math.min(drawdown, value / peak - 1);
    returns.push(value / values[i - 1] - 1);
    sum += returns.at(-1);
  }
  const steps = end - start;
  const mean = sum / (steps + 1);
  const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / steps;
  const gain = values[end] / values[start];
  return {
    total_return: gain - 1,
    annual_return: gain ** (252 / steps) - 1,
    annual_volatility: Math.sqrt(variance) * scale,
    sharpe: variance > 0 ? scale * mean / Math.sqrt(variance) : null,
    max_drawdown: drawdown,
  };
}

// Welford recurrence for all end dates from each start. No price changes,
// retraining or trading simulation. Skip constant paths with undefined Sharpe.
export function sweep(pair, min = minimumSteps) {
  const [ann, mps] = pair;
  const n = ann.length;
  if (n !== mps.length || !Number.isInteger(min) || min < 1 || min >= n)
    throw Error('Invalid pair or minimum length');
  const output = Array.from({length:n}, () => ({positive:0, negative:0, ties:0, missing:0, sum:0}));
  for (let start = 0; start < n - min; start++) {
    let am = 0, bm = 0, a2 = 0, b2 = 0;
    for (let end = start + 1; end < n; end++) {
      const steps = end - start;
      const a = ann[end] / ann[end - 1] - 1, b = mps[end] / mps[end - 1] - 1;
      const da = a - am, db = b - bm;
      am += da / (steps + 1);
      bm += db / (steps + 1);
      a2 += da * (a - am);
      b2 += db * (b - bm);
      if (steps < min) continue;
      const row = output[steps];
      if (!(a2 > 0 && b2 > 0)) { row.missing++; continue; }
      const delta = scale * (bm / Math.sqrt(b2 / steps) - am / Math.sqrt(a2 / steps));
      row.sum += delta;
      if (Math.abs(delta) < 1e-12) row.ties++;
      else if (delta > 0) row.positive++;
      else row.negative++;
    }
  }
  return output.slice(min);
}

export function summarize(results, min = minimumSteps) {
  return results[0].map((_, i) => {
    const row = {steps:i + min, positive:0, negative:0, ties:0, missing:0, sum:0};
    for (const seed of results) {
      for (const key of ['positive','negative','ties','missing','sum']) row[key] += seed[i][key];
    }
    const count = row.positive + row.negative + row.ties;
    return {...row, count, mean:count ? row.sum / count : null};
  });
}
