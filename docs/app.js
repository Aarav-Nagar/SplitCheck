'use strict';
// snapshot.js gives `research` and `score` (copied from engine.mjs);
// kernel.js gives splitKernel() (copied from map.mjs).
const el = id => document.getElementById(id);
const tools = splitKernel();
const study = {
  dates: research.dates,
  pairs: research.paths.map(([, ann, mps]) => [ann, mps]),
  base: research.paths.map(([base]) => base),
  names: ['Neural network signal', 'MPS signal'], short: ['Neural network', 'MPS signal'], own: false,
};
const INK = {mps: [21, 64, 196], ann: [255, 176, 0]};
const MIN = 21;
let fullDepth = 0.25;
const num = x => x.toLocaleString('en-US');
const dec = (x, d = 3) => x === null || Number.isNaN(x) ? 'undefined' : x.toFixed(d).replace('-', '−');
const gapText = g => Math.abs(g) < 0.01 ? dec(Math.abs(g), 4) : dec(Math.abs(g));
const share = (a, b) => (100 * a / b).toFixed(a && a / b < 0.01 ? 2 : 1) + '%';
const day = i => /^\d{4}-\d\d-\d\d$/.test(data.dates[i])
  ? new Date(data.dates[i] + 'T00:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'})
  : data.dates[i];
const escape = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

let data = study, map = null, rows = null, spots = [], regions = [], box = null, image = null, mask = null;
let start = 0, end = research.dates.length - 1, claim = null, metrics = [], frame = 0, settle = 0, computeMs = 0, drawn = false;
const last = () => data.dates.length - 1;

/* ---------- the map is computed off the main thread when the browser allows ---------- */
function compute(pairs, min) {
  const began = performance.now();
  const inline = () => {
    const result = tools.windowMap(pairs, min);
    return {result, ms: performance.now() - began, worker: false};
  };
  return new Promise((resolve, reject) => {
    const fallback = () => setTimeout(() => { try { resolve(inline()); } catch (e) { reject(e); } }, 30);
    let worker, url;
    try {
      url = URL.createObjectURL(new Blob([splitKernel.toString() +
        '\nonmessage=e=>{const m=splitKernel().windowMap(e.data.pairs,e.data.min);' +
        'postMessage(m,[m.gap.buffer,m.mps.buffer,m.ann.buffer])}'], {type: 'text/javascript'}));
      worker = new Worker(url);
    } catch { fallback(); return; }
    const done = () => { worker.terminate(); URL.revokeObjectURL(url); };
    worker.onmessage = e => { done(); resolve({result: e.data, ms: performance.now() - began, worker: true}); };
    worker.onerror = () => { done(); fallback(); };
    worker.postMessage({pairs, min});
  });
}

function paintImage() {
  const n = map.days;
  // The study keeps a fixed scale. A single uploaded pair has its own range, so
  // full depth is set at the 90th percentile of its gaps.
  fullDepth = 0.25;
  if (data.own) {
    const sizes = Float64Array.from(map.gap.filter(g => !Number.isNaN(g)), Math.abs).sort();
    fullDepth = sizes[Math.floor(0.9 * (sizes.length - 1))] || 0.25;
  }
  el('depth').textContent = fullDepth === 0.25 ? '0.25' : fullDepth.toPrecision(2);
  el('gapOf').textContent = data.own ? 'the Sharpe ratio' : 'the ten-run average Sharpe ratio';
  image = document.createElement('canvas');
  mask = document.createElement('canvas');
  image.width = image.height = mask.width = mask.height = n;
  const pixels = new ImageData(n, n), dots = new ImageData(n, n);
  for (let s = 0; s < n; s++) {
    for (let e = s + map.min; e < n; e++) {
      const g = map.gap[s * n + e];
      const at = ((n - 1 - e) * n + s) * 4;
      if (Number.isNaN(g)) { pixels.data.set([214, 217, 222, 255], at); continue; }
      const t = 0.05 + 0.95 * Math.sqrt(Math.min(1, Math.abs(g) / fullDepth));
      const ink = g > 0 ? INK.mps : INK.ann;
      for (let c = 0; c < 3; c++) pixels.data[at + c] = 255 + (ink[c] - 255) * t;
      pixels.data[at + 3] = 255;
      if (g > 0) dots.data.set([0, 0, 0, 255], at);
    }
  }
  image.getContext('2d').putImageData(pixels, 0, 0);
  mask.getContext('2d').putImageData(dots, 0, 0);
}

// The centre of the widest solid patch of each colour, for its direct label.
function findRegions() {
  const n = map.days, grid = 72, cells = [];
  for (let i = 0; i < grid; i++) for (let j = 0; j < grid; j++) {
    const s = Math.round(i * (n - 1) / (grid - 1)), e = Math.round(j * (n - 1) / (grid - 1));
    const g = e - s >= map.min ? map.gap[s * n + e] : NaN;
    cells.push({i, j, s, e, side: g > 0 ? 1 : g < 0 ? -1 : 0});
  }
  const wide = box && box.w > 640;
  return [-1, 1].map(side => {
    let best = null;
    const other = cells.filter(c => c.side !== side);
    for (const c of cells) {
      const fx = c.s / (n - 1), fy = c.e / (n - 1);
      if (c.side !== side || fx < 0.14 || fx > 0.82 || fy > 0.94 || fy < 0.08) continue;
      let room = Math.min(c.i + 1, grid - c.j);
      // Labels are wider than tall, so height costs more than width.
      for (const o of other) room = Math.min(room, Math.hypot((o.i - c.i) / 2.2, o.j - c.j));
      if (!best || room > best.room) best = {side, s: c.s, e: c.e, room};
    }
    // A patch too small to hold its name would only hide the marks on it.
    return best && best.room >= 2 ? best : null;
  }).filter(Boolean);
}

/* ---------- drawing ---------- */
const X = i => box.x + box.w * i / (map.days - 1);
const Y = j => box.y + box.h * (1 - j / (map.days - 1));

// Keep the headline inside the empty half of the map: shrink it, and if it
// still would cross the diagonal, set it above the map.
function fitTitle() {
  const plate = el('map').parentElement, title = plate.querySelector('.title');
  plate.classList.remove('compact', 'stacked');
  if (getComputedStyle(title).position !== 'absolute') return;
  const clear = () => {
    const m = el('map').getBoundingClientRect(), t = title.getBoundingClientRect();
    const w = m.width - 54, h = m.height - 90;
    const diagonal = m.top + 44 + h * (1 - (t.left - m.left - 46) / w);
    return t.top > diagonal + 30;
  };
  if (clear()) return;
  plate.classList.add('compact');
  if (clear()) return;
  plate.classList.replace('compact', 'stacked');
}

function layout() {
  fitTitle();
  const host = el('map'), width = host.clientWidth, height = host.clientHeight;
  if (!map || width < 100) return;
  box = {x: 46, y: 44, w: width - 46 - 8, h: height - 44 - 46, width, height};
  const ratio = Math.min(3, window.devicePixelRatio || 1), canvas = el('paint');
  Object.assign(canvas.style, {left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px'});
  canvas.width = Math.round(box.w * ratio); canvas.height = Math.round(box.h * ratio);
  const c = canvas.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.drawImage(image, 0, 0, canvas.width, canvas.height);
  // A second texture for MPS areas, laid in screen space so colour is not the only cue.
  const screen = document.createElement('canvas');
  screen.width = canvas.width; screen.height = canvas.height;
  const d = screen.getContext('2d');
  const tile = document.createElement('canvas');
  tile.width = tile.height = Math.round(6 * ratio);
  const t = tile.getContext('2d');
  t.fillStyle = 'rgba(255,255,255,.55)';
  t.beginPath(); t.arc(tile.width / 2, tile.height / 2, 1.05 * ratio, 0, 7); t.fill();
  d.drawImage(mask, 0, 0, canvas.width, canvas.height);
  d.globalCompositeOperation = 'source-in';
  d.fillStyle = d.createPattern(tile, 'repeat');
  d.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(screen, 0, 0);
  // Only the triangle takes touches, so the rest of a phone screen still scrolls.
  const hit = el('hit');
  Object.assign(hit.style, {left: box.x - 14 + 'px', top: box.y - 14 + 'px', width: box.w + 28 + 'px', height: box.h + 28 + 'px',
    clipPath: 'polygon(0 0, 100% 0, 100% 26px, 26px 100%, 0 100%)'});
  regions = findRegions();
  drawOverlay();
}

function drawOverlay() {
  if (!box) return;
  const {x, y, w, h} = box, n = map.days;
  // The frame follows the shortest window scored, so no blank strip sits inside it.
  let out = `<path d="M${x} ${y}H${X(n - 1 - map.min)}L${x} ${Y(map.min)}Z M${x} ${Y(map.min)}V${y + h}H${x + w}" fill="none" stroke="#121417" stroke-width="1.2"/>`;
  // Years along both edges.
  const starts = [0];
  for (let i = 1; i < n; i++) if (data.dates[i].slice(0, 4) !== data.dates[i - 1].slice(0, 4)) starts.push(i);
  const isDated = /^\d{4}-/.test(data.dates[0]) && starts.length > 1 && starts.length < 12;
  const ticks = isDated ? starts : [0, 1, 2, 3].map(k => Math.round(k * (n - 1) / 4));
  ticks.forEach((t, k) => {
    const next = k + 1 < ticks.length ? ticks[k + 1] : n - 1, mid = (t + next) / 2;
    const label = escape(isDated ? data.dates[t].slice(0, 4) : 'day ' + (t + 1));
    out += `<path d="M${X(t)} ${y + h}v7M${x} ${Y(t)}h-7" stroke="#121417"/>`;
    out += `<text x="${isDated ? X(mid) : X(t)}" y="${y + h + 21}" text-anchor="${isDated ? 'middle' : 'start'}">${label}</text>`;
    out += `<text x="${x - 9}" y="${isDated ? Y(mid) + 5 : Y(t) - 4}" text-anchor="end">${isDated ? label : t + 1}</text>`;
  });
  out += `<text x="${x + w}" y="${y + h + 41}" text-anchor="end" font-weight="700">Start date</text>`;
  out += `<text x="0" y="${y - 24}" font-weight="700">End date</text>`;
  for (const r of regions) {
    const name = r.side > 0 ? (data.own ? data.names[1] + ' ahead' : 'MPS signal ahead')
      : (data.own ? data.names[0] + ' ahead' : 'Neural network ahead');
    const half = name.length * (w > 560 ? 5.2 : 4.2);
    // Step aside when the chosen point sits on the name.
    const rx = clamp(X(r.s), x + half, x + w - half), dy = Y(end) - Y(r.e), near = Math.abs(X(start) - rx) < half + 16 && Math.abs(dy) < 26;
    out += `<text class="on region" text-anchor="middle" x="${rx}" y="${Y(r.e) + 6 + (near ? dy + (dy > 0 ? -32 : 32) : 0)}">${escape(name)}</text>`;
  }
  if (claim) {
    // Every window of the same length lies on one line parallel to the diagonal.
    const steps = end - start;
    out += `<path d="M${X(0)} ${Y(steps)}L${X(n - 1 - steps)} ${Y(n - 1)}" stroke="#fff" stroke-width="5" fill="none"/>` +
      `<path d="M${X(0)} ${Y(steps)}L${X(n - 1 - steps)} ${Y(n - 1)}" stroke="#121417" stroke-width="2" stroke-dasharray="7 5" fill="none"/>`;
    if (n - 1 - steps > n * 0.04)
      out += `<text class="on" x="${X((n - 1 - steps) / 2) + 8}" y="${Y((n - 1 + steps) / 2) + 20}">Same length</text>`;
  }
  const px = X(start), py = Y(end);
  out += `<path d="M${px} ${py}V${y + h}M${px} ${py}H${x}" stroke="#121417" stroke-width="1" stroke-dasharray="2 3" fill="none"/>`;
  const placed = [];
  for (const spot of spots) {
    if (!spot.mark) continue;
    const sx = X(spot.start), sy = Y(spot.end);
    const short = w < 560;
    const text = short ? spot.tiny : spot.mark;
    let tx = sx + 10, ty = sy + 5, anchor = 'start';
    if (spot.start === 0 && spot.end === n - 1) ty = sy + 20;
    else if (spot.end - spot.start < n * 0.05) { tx = sx + 12; ty = sy + 16; }
    out += `<circle cx="${sx}" cy="${sy}" r="4.5" fill="#fff" stroke="#121417" stroke-width="2"/>`;
    // Short windows sit close together on the diagonal; move a second label down.
    while (text && placed.some(([px2, py2]) => Math.abs(px2 - tx) < 170 && Math.abs(py2 - ty) < 17)) ty += 17;
    placed.push([tx, ty]);
    if (text) out += `<text class="on" x="${tx}" y="${ty}" text-anchor="${anchor}">${escape(text)}</text>`;
  }
  out += `<circle cx="${px}" cy="${py}" r="12" fill="none" stroke="#fff" stroke-width="6"/>` +
    `<circle cx="${px}" cy="${py}" r="12" fill="none" stroke="#121417" stroke-width="3"/>` +
    `<circle cx="${px}" cy="${py}" r="2.5" fill="#121417"/>`;
  el('overlay').setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  el('overlay').innerHTML = out;
}

function drawLines() {
  const svg = el('lines'), w = svg.clientWidth, h = svg.clientHeight;
  if (w < 100) return;
  const curves = [0, 1].map(k => {
    const out = [];
    for (let i = start; i <= end; i++) {
      let total = 0;
      for (const pair of data.pairs) total += pair[k][i] / pair[k][start];
      out.push(100 * total / data.pairs.length);
    }
    return out;
  });
  let low = 100, high = 100;
  for (const curve of curves) for (const v of curve) { low = Math.min(low, v); high = Math.max(high, v); }
  const pad = Math.max(1, (high - low) * 0.06); low -= pad; high += pad;
  const left = 2, right = w - 104, x = i => left + (right - left) * i / (end - start);
  const y = v => 8 + (h - 16) * (high - v) / (high - low);
  let out = `<path d="M${left} ${y(100)}H${right}" stroke="#121417" stroke-dasharray="2 4"/>`;
  const path = curve => curve.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
  // Marigold carries an ink edge so it holds against white.
  out += `<g fill="none" stroke-linejoin="round"><path d="${path(curves[0])}" stroke="#121417" stroke-width="4.6"/>` +
    `<path d="${path(curves[0])}" stroke="#ffb000" stroke-width="2.8"/>` +
    `<path d="${path(curves[1])}" stroke="#1540c4" stroke-width="2"/></g>`;
  let labels = curves.map((c, k) => ({k, v: c.at(-1), y: y(c.at(-1)) + 5})).sort((a, b) => a.y - b.y);
  if (labels[1].y - labels[0].y < 36) {
    const mid = clamp((labels[0].y + labels[1].y) / 2, 30, h - 28);
    labels[0].y = mid - 18; labels[1].y = mid + 18;
  }
  for (const label of labels) {
    const name = data.own ? data.names[label.k].slice(0, 11) : ['Network', 'MPS'][label.k];
    out += `<circle cx="${right}" cy="${y(label.v)}" r="4" fill="${label.k ? '#1540c4' : '#ffb000'}" stroke="#121417" stroke-width="${label.k ? 0 : 1.2}"/>`;
    out += `<text x="${right + 10}" y="${label.y - 9}" font-weight="700">${escape(name)}</text><text x="${right + 10}" y="${label.y + 8}">$${label.v.toFixed(2)}</text>`;
  }
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('aria-label', `${data.names[0]} ended at $${curves[0].at(-1).toFixed(2)} and ${data.names[1]} at $${curves[1].at(-1).toFixed(2)}.`);
  svg.innerHTML = out;
}

/* ---------- the chosen window ---------- */
function measure() {
  metrics = data.pairs.map(([a, b], i) => [data.base ? score(data.base[i], start, end) : null, score(a, start, end), score(b, start, end)]);
  const mean = k => metrics.reduce((s, m) => s + m[k].sharpe, 0) / metrics.length;
  const gaps = metrics.map(m => m[1].sharpe === null || m[2].sharpe === null ? null : m[2].sharpe - m[1].sharpe);
  const gap = gaps.includes(null) ? NaN : gaps.reduce((s, g) => s + g, 0) / gaps.length;
  return {gaps, gap, means: gap === gap ? [mean(1), mean(2)] : [NaN, NaN],
    mps: gaps.filter(g => g >= 1e-12).length, ann: gaps.filter(g => g <= -1e-12).length};
}

function render() {
  frame = 0;
  const m = measure(), side = m.gap >= 1e-12 ? 'mps' : m.gap <= -1e-12 ? 'ann' : 'tie';
  const winnerName = side === 'mps' ? data.names[1] : data.names[0];
  el('winner').innerHTML = `<i class="sw-${side}"></i><span>` + (side === 'tie'
    ? (Number.isNaN(m.gap) ? 'No ranking: one series never moves here' : 'A tie')
    : `${escape(winnerName)} ahead by ${gapText(m.gap)}`) + '</span>';
  el('range').textContent = `${day(start)} to ${day(end)}, ${num(end - start)} trading days. ` +
    (data.own ? '' : 'Gap in average Sharpe ratio: return per unit of ups and downs.');
  const agreeing = side === 'mps' ? m.mps : m.ann;
  el('seeds').hidden = data.pairs.length === 1;
  if (data.pairs.length === 1) {
    el('agree').textContent = `Sharpe ratio: ${data.names[0]} ${dec(m.means[0])}, ${data.names[1]} ${dec(m.means[1])}.`;
  } else {
    el('agree').textContent = side === 'tie' ? 'The ten training runs average to a tie.'
      : `${agreeing} of 10 training runs agree.` + (agreeing < 5 ? ' Most runs disagree with the average.' : agreeing === 5 ? ' The other 5 say the opposite.' : '');
    el('seeds').innerHTML = m.gaps.map((g, i) => {
      const s = g >= 1e-12 ? 'mps' : g <= -1e-12 ? 'ann' : 'tie';
      const title = `Run ${i}: ${s === 'tie' ? 'tie' : (s === 'mps' ? data.names[1] : data.names[0]) + ' ahead by ' + gapText(g)}`;
      return `<li class="sw-${s}" title="${escape(title)}" aria-label="${escape(title)}"><span aria-hidden="true">${i}</span></li>`;
    }).join('');
  }
  // Narrow screens show the result beside the finger, above the map.
  el('now').textContent = `${el('winner').textContent}. ${data.pairs.length > 1 && side !== 'tie' ? agreeing + ' of 10 runs agree.' : ''} ${day(start)} to ${day(end)}.`;
  el('from').value = start; el('to').value = end;
  el('from').setAttribute('aria-valuetext', day(start)); el('to').setAttribute('aria-valuetext', day(end));
  el('fromText').textContent = day(start); el('toText').textContent = day(end);
  // The two handles sit side by side, so they never cover each other on a short window.
  el('fill').style.left = `calc((100% - 22px) * ${start / last()})`;
  el('fill').style.width = `calc((100% - 22px) * ${(end - start) / last()} + 22px)`;
  for (const [i, button] of [...el('spots').children].entries())
    button.setAttribute('aria-pressed', String(spots[i].start === start && spots[i].end === end));
  const seeds = data.pairs.length > 1;
  el('head').innerHTML = '<tr><th scope="col">' + (seeds ? 'Run' : 'Series') + '</th>' + (data.base ? '<th scope="col">Plain agent</th>' : '') +
    `<th scope="col">${escape(data.short[0])}</th><th scope="col">${escape(data.short[1])}</th><th scope="col">Gap (second minus first)</th></tr>`;
  el('rows').innerHTML = metrics.map((s, i) => `<tr><th scope="row">${seeds ? i : 'Yours'}</th>` +
    s.filter(Boolean).map(v => `<td>${dec(v.sharpe)}</td>`).join('') + `<td>${dec(m.gaps[i])}</td></tr>`).join('');
  drawOverlay();
  drawLines();
  clearTimeout(settle);
  settle = setTimeout(() => {
    el('announce').textContent = `${day(start)} to ${day(end)}. ${el('winner').textContent}. ${el('agree').textContent}`;
  }, 600);
}

function select(a, b, {keepClaim = false, save = true} = {}) {
  const n = data.dates.length;
  a = Math.round(a); b = Math.round(b);
  if (b - a < MIN) { a = clamp(Math.round((a + b - MIN) / 2), 0, n - 1 - MIN); b = a + MIN; }
  a = clamp(a, 0, n - 1 - MIN); b = clamp(b, a + MIN, n - 1);
  if (!keepClaim && claim) setClaim(null);
  start = a; end = b;
  if (!frame) frame = requestAnimationFrame(render);
  if (save) remember();
}

let saving = 0;
function remember() {
  clearTimeout(saving);
  saving = setTimeout(() => {
    if (data.own) return;
    const hash = `#from=${data.dates[start]}&to=${data.dates[end]}` + (claim ? '&claim=' + claim : '');
    history.replaceState(null, '', hash);
  }, 200);
}

function restore() {
  const query = new URLSearchParams(location.hash.slice(1));
  const a = data.dates.indexOf(query.get('from')), b = data.dates.indexOf(query.get('to'));
  const side = query.get('claim');
  if (a >= 0 && b - a >= MIN) select(a, b, {save: false});
  if (side === 'mps' || side === 'ann') setClaim(side, false);
}

/* ---------- make it say what you want ---------- */
function setClaim(side, move = true) {
  claim = side;
  for (const button of el('choose').children) button.setAttribute('aria-pressed', String(button.dataset.side === side));
  el('story').hidden = !side;
  if (!side || !map) return;
  const sign = side === 'mps' ? 1 : -1, found = tools.extremes(map, sign).longest;
  const winner = data.names[side === 'mps' ? 1 : 0], loser = data.names[side === 'mps' ? 0 : 1];
  if (!found) { el('story').innerHTML = `<p>No window of at least ${MIN} days puts ${escape(winner)} ahead. There is nothing to cherry-pick.</p>`; return; }
  select(found.start, found.end, {keepClaim: true, save: false});
  const at = found.start * map.days + found.end, row = rows[found.steps - MIN];
  const against = sign > 0 ? row.ann : row.mps;
  const allAgainst = rows.reduce((s, r) => s + (sign > 0 ? r.ann : r.mps), 0);
  const all = rows.reduce((s, r) => s + r.count, 0);
  const full = found.start === 0 && found.end === last();
  const subject = data.own ? winner : side === 'mps' ? 'the MPS signal' : 'the neural network';
  const object = data.own ? loser : side === 'mps' ? 'the neural network' : 'the MPS signal';
  const headline = full
    ? `Across the whole test, ${day(found.start)} to ${day(found.end)}, ${subject} beat ${object}`
    : `Over ${num(found.steps)} trading days, to ${day(found.end)}, ${subject} beat ${object}`;
  const items = [];
  items.push(`The lead is <b>${gapText(found.lead)}</b> in Sharpe ratio` + (found.lead < 0.005 ? ', which is as good as a tie.' : '.'));
  if (!full) {
    const cut = [];
    if (found.start) cut.push(`the first ${num(found.start)} trading days, so it starts on ${escape(day(found.start))}`);
    if (found.end < last()) cut.push(`the last ${num(last() - found.end)} trading days`);
    items.push(`It was chosen by dropping ${cut.join(', and ')}.`);
  }
  items.push(row.count === 1
    ? 'Only one window is this long, so no other window of its length can disagree. That is not extra support.'
    : `There are ${num(row.count)} windows of exactly this length. <b>${num(against)} of them (${share(against, row.count)})</b> put the other side ahead. They lie on the dashed line.`);
  items.push(`Across all ${num(all)} windows of every length, ${share(allAgainst, all)} put the other side ahead.`);
  items.push('Windows like these overlap heavily, so these shares describe this sample. They are not probabilities.');
  if (data.pairs.length > 1) {
    const agree = sign > 0 ? map.mps[at] : map.ann[at];
    items.push(`The headline is an average: <b>${agree} of 10 training runs</b> agree and ${10 - agree} do not.`);
  }
  el('story').innerHTML = `<blockquote class="for-${side}">“${escape(headline)}”</blockquote>` +
    `<h3>What that headline leaves out</h3><ul>${items.map(t => `<li>${t}</li>`).join('')}</ul>` +
    '<p class="toMap"><a href="#top">See this window on the map</a></p>';
  if (move) {
    remember();
    el('announce').textContent = headline;
  }
}

/* ---------- input ---------- */
const hit = el('hit');
function fromPointer(event, snap) {
  const r = el('map').getBoundingClientRect(), px = event.clientX - r.left, py = event.clientY - r.top;
  if (snap) {
    const near = spots.find(s => Math.hypot(X(s.start) - px, Y(s.end) - py) < 14);
    if (near) { select(near.start, near.end); return; }
  }
  select((px - box.x) / box.w * last(), (1 - (py - box.y) / box.h) * last());
}
hit.addEventListener('pointerdown', e => {
  if (!map || e.button) return;
  hit.setPointerCapture(e.pointerId);
  hit.focus({preventScroll: true, focusVisible: false});
  fromPointer(e, true);
});
hit.addEventListener('pointermove', e => { if (hit.hasPointerCapture(e.pointerId)) fromPointer(e, false); });
hit.addEventListener('keydown', e => {
  const step = e.shiftKey ? MIN : 1;
  const move = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowDown: [0, -step], ArrowUp: [0, step]}[e.key];
  if (!move || !map) return;
  e.preventDefault();
  const a = clamp(start + move[0], 0, end - MIN);
  select(a, clamp(end + move[1], a + MIN, last()));
});
el('from').addEventListener('input', () => select(Math.min(+el('from').value, end - MIN), end));
el('to').addEventListener('input', () => select(start, Math.max(+el('to').value, start + MIN)));

document.addEventListener('click', e => {
  const link = e.target.closest('a[href^="#"]');
  if (!link) return;
  e.preventDefault();
  const target = link.closest('.toMap') ? el('map') : el(link.getAttribute('href').slice(1));
  target.scrollIntoView({block: link.closest('.toMap') ? 'center' : 'start'});
  if (link.classList.contains('skip')) { target.tabIndex = -1; target.focus({preventScroll: true}); }
});

el('download').addEventListener('click', () => {
  const keys = Object.keys(metrics[0][1]);
  const out = [['first_date', 'last_date', 'seed', 'model', ...keys].join(',')];
  const cell = v => /[",\r\n]|^[=+\-@]/.test(v) ? '"' + String(v).replace(/^([=+\-@])/, "'$1").replaceAll('"', '""') + '"' : v;
  const models = data.own ? data.names : ['Base', 'ANN', 'MPS'];
  metrics.forEach((seed, i) => seed.filter(Boolean).forEach((m, k) =>
    out.push([cell(data.dates[start]), cell(data.dates[end]), i, cell(models[k]), ...keys.map(key => m[key])].join(','))));
  const url = URL.createObjectURL(new Blob([out.join('\r\n') + '\r\n'], {type: 'text/csv'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = data.own ? 'splitcheck-your-window.csv' : `splitcheck-${data.dates[start]}-${data.dates[end]}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  el('said').textContent = 'CSV saved to your downloads.';
});
el('share').addEventListener('click', async () => {
  if (data.own) { el('said').textContent = 'Links only work for the study. Your file stays in this tab.'; return; }
  clearTimeout(saving);
  history.replaceState(null, '', `#from=${data.dates[start]}&to=${data.dates[end]}` + (claim ? '&claim=' + claim : ''));
  try { await navigator.clipboard.writeText(location.href); el('said').textContent = 'Link copied.'; }
  catch { el('said').textContent = 'Copy the link from the address bar.'; }
});

/* ---------- loading a data set ---------- */
let loading = 0;
function makeSpots() {
  const n = data.dates.length, out = [{label: 'Full period', mark: 'Full period', tiny: 'All', start: 0, end: n - 1}];
  if (!data.own) out.push({label: '2019', mark: '2019', tiny: '2019', start: 0, end: data.dates.findLastIndex(d => d.startsWith('2019'))});
  for (const [side, k] of [[-1, 0], [1, 1]]) {
    const found = tools.extremes(map, side).strongest;
    if (!found) continue;
    const who = data.own ? data.names[k] : ['neural network', 'MPS'][k];
    out.push({label: 'Strongest for ' + who, mark: 'Strongest for ' + who, tiny: '', start: found.start, end: found.end});
  }
  return out;
}

async function show(next) {
  const ticket = ++loading;
  el('busy').hidden = false;
  el('busy').textContent = 'Scoring every window…';
  const made = await compute(next.pairs, MIN);
  if (ticket !== loading) return;
  data = next; map = made.result; computeMs = made.ms;
  rows = tools.byLength(map);
  claim = null; setClaim(null);
  start = 0; end = last();
  spots = makeSpots();
  el('from').max = el('to').max = last();
  el('spots').replaceChildren(...spots.map(spot => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = spot.label;
    b.addEventListener('click', () => select(spot.start, spot.end));
    return b;
  }));
  el('choose').replaceChildren(...['mps', 'ann'].map(side => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.side = side; b.setAttribute('aria-pressed', 'false');
    const name = data.own ? data.names[side === 'mps' ? 1 : 0] : side === 'mps' ? 'MPS' : 'Neural network';
    b.innerHTML = `<i class="sw-${side}"></i>${escape(name)} wins`;
    b.addEventListener('click', () => {
      setClaim(side);
      el('story').scrollIntoView({block: 'nearest'});
    });
    return b;
  }));
  paintImage();
  el('busy').hidden = true;
  el('ghost').hidden = true;
  layout();
  if (!drawn) { el('paint').classList.add('print'); drawn = true; }
  const total = rows.reduce((s, r) => s + r.count, 0);
  el('live').textContent = `In this tab it scored ${num(total)} windows${data.pairs.length > 1 ? ' for ten pairs of runs' : ''} in ${Math.round(computeMs)} ms, ${made.worker ? 'including starting the worker' : 'without a worker'}.`;
  el('caveat').textContent = data.own
    ? 'Windows overlap heavily and come from one stretch of history. Shares describe this file. They are not probabilities, and this is not investment advice.'
    : `Neither signal is shown to be better: the study’s 95% interval for the full-period gap, MPS minus neural network, is ${dec(research.primary.paired_seed_bootstrap_95pct_lower)} to +${dec(research.primary.paired_seed_bootstrap_95pct_upper)}, which includes zero. Not investment advice.`;
  el('explain').hidden = data.own;
  el('studyFacts').hidden = data.own;
  el('back').hidden = !data.own;
  el('heading').textContent = data.own ? 'Every window in your file' : 'Change the dates and the winner changes';
  el('dotted').textContent = data.names[1];
  el('averaged').textContent = data.own ? 'Value' : 'Average account value';
  el('runsLabel').textContent = data.own ? 'Sharpe ratio of both columns' : 'Sharpe ratio for every training run';
  render();
}

function facts() {
  const p = research.primary, b = research.benchmark;
  const paired = research.horizons.reduce((s, r) => s + r.count, 0);
  const seedMps = research.horizons.reduce((s, r) => s + r.positive, 0);
  el('checks').textContent = `All ${research.checks} published values (total return, yearly return, yearly volatility, Sharpe and largest drop, for 30 runs) are reproduced, with a largest error of ${research.worstError.toExponential(1)}. Tests compare the map with the original scoring function window by window. In the benchmark, serial and parallel runs must give identical results.`;
  el('bench').textContent = `Scoring ${num(b.pairedWindows)} paired windows took a median ${b.medianParallelMs.toFixed(1)} ms with ${b.workers} workers and ${b.medianSerialMs.toFixed(1)} ms with one, a ${b.speedup.toFixed(2)} times speedup. Measured on ${b.platform === 'win32' ? 'Windows' : b.platform} ${b.arch}, ${b.cpu}, Node ${b.node.slice(1)}, nine warmed runs each, counting worker messaging and excluding file loading, worker startup and verification. This is Node, not the map in your tab.`;
  el('limitInterval').textContent = `Over the full period MPS led in ${p.positive_seeds} of ${p.n_matched_seeds} seeds. The study’s paired bootstrap 95% interval, ${dec(p.paired_seed_bootstrap_95pct_lower)} to +${dec(p.paired_seed_bootstrap_95pct_upper)}, includes zero, so neither signal is shown to be better. Other windows are exploratory and have no interval.`;
  return {paired, seedMps};
}

const counted = facts();
el('file').addEventListener('change', async () => {
  const file = el('file').files[0];
  if (!file) return;
  try {
    if (file.size > 2e6) throw Error('That file is over 2 MB. Keep a date and two value columns, at most 3,000 rows.');
    const parsed = tools.parseCsv(await file.text());
    await show({dates: parsed.dates, pairs: [parsed.values], base: null, names: parsed.names, short: parsed.names, own: true});
    el('fileSays').textContent = `Loaded ${num(parsed.dates.length)} days. The map at the top now shows your file.`;
    history.replaceState(null, '', location.pathname + location.search);
    el('top').scrollIntoView();
  } catch (error) {
    el('busy').hidden = true;
    el('fileSays').textContent = 'Could not load that file. ' + error.message;
  }
  el('file').value = '';
});
// A real pair from the study's first run, in the same form as anyone's own file.
el('sample').addEventListener('click', async () => {
  const [plain, , mps] = research.paths[0];
  const parsed = tools.parseCsv('date,Plain bot,MPS bot\n' + research.dates.map((d, i) => `${d},${plain[i]},${mps[i]}`).join('\n'));
  await show({dates: parsed.dates, pairs: [parsed.values], base: null, names: parsed.names, short: parsed.names, own: true});
  el('fileSays').textContent = 'Loaded a sample: the plain bot and the MPS bot from training run 0 of the study.';
  history.replaceState(null, '', location.pathname + location.search);
  el('top').scrollIntoView();
});
el('back').addEventListener('click', async () => {
  await show(study);
  el('fileSays').textContent = 'Back to the study.';
  el('top').scrollIntoView();
});
window.addEventListener('hashchange', () => { if (map && !data.own && location.hash.startsWith('#from=')) restore(); });
new ResizeObserver(() => layout()).observe(el('map'));
new ResizeObserver(() => { if (map) drawLines(); }).observe(el('lines'));

const arrival = location.hash;
show(study).then(() => {
  history.replaceState(null, '', location.pathname + location.search + arrival);
  restore();
  const meanWins = rows.reduce((s, r) => s + r.mps, 0), total = rows.reduce((s, r) => s + r.count, 0);
  el('twoCounts').textContent = `By the ten-run average, which is what the map colours, MPS leads in ${num(meanWins)} of ${num(total)} windows (${share(meanWins, total)}). Counting each run’s comparison separately, MPS leads in ${num(counted.seedMps)} of ${num(counted.paired)} (${share(counted.seedMps, counted.paired)}). They answer different questions.`;
});
