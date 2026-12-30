// Exclude the selected start itself. Shifting both endpoints keeps the window length fixed.
// Neighbours overlap heavily. These are alternative dates, not independent observations.
export function nearby(start, last, gap, floor, radius = 5) {
  const classify = i => {
    const value = gap(i);
    return Number.isFinite(value) && Math.abs(value) >= Math.max(floor, 1e-12) ? Math.sign(value) : 0;
  };
  const anchor = classify(start), counts = { '1': 0, '0': 0, '-1': 0 };
  let reversal = null, different = null, size = 0;
  for (let d = 1; d <= radius; d++) {
    for (const i of [start - d, start + d]) {
      if (i < 0 || i > last) continue;
      const side = classify(i);
      counts[side]++;
      size++;
      if (side !== anchor) different ??= i;
      if (anchor * side === -1) reversal ??= i;
    }
  }
  return { anchor, counts, size, reversal, different };
}
