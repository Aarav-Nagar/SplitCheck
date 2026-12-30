import test from 'node:test';
import assert from 'node:assert/strict';
import { nearby } from '../docs/nearby.js';

test('fixed length and clipped ends exclude the anchor and resolve ties earlier first', () => {
  const a = [-0.2, -0.1, 0, 0.2, NaN, -0.1, 0.02, 0.2, 0.1, -0.1];
  const n = nearby(3, 9, i => a[i], 0.1);
  assert.deepEqual(n, { anchor: 1, size: 8, counts: { '1': 2, '-1': 3, '0': 3 }, different: 2, reversal: 1 });
  assert.equal(nearby(0, 9, i => a[i], 0).size, 5);
  assert.equal(nearby(9, 9, i => a[i], 0).size, 5);
});

test('a tie, below-cutoff gap, or missing score never counts as a reversal', () => {
  const a = [0, 0.04, 0.1, NaN, -0.05, 0.01];
  const n = nearby(1, 5, i => a[i], 0.05);
  assert.deepEqual([n.anchor, n.different, n.reversal], [0, 2, null]);
  assert.equal(nearby(2, 5, i => a[i], 0.05).reversal, 4);
  assert.equal(nearby(2, 5, i => a[i], 0.051).reversal, null);
  assert.equal(nearby(0, 0, () => 1, 0).size, 0);
});
