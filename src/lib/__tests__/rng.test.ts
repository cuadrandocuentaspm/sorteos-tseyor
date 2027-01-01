import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildEligiblePool,
  pickEligibleWinner,
} from '../rng.ts';

describe('RNG & Eligible Pool', () => {
  it('builds full pool when no exclusions are given', () => {
    const pool = buildEligiblePool(1, 40, []);
    assert.equal(pool.length, 40);
    assert.equal(pool[0], 1);
    assert.equal(pool[39], 40);
  });

  it('excludes specified numbers cleanly', () => {
    const pool = buildEligiblePool(1, 10, [2, 5, 10, 99]);
    assert.deepEqual(pool, [1, 3, 4, 6, 7, 8, 9]);
  });

  it('picks a winner strictly inside eligible pool', () => {
    const excluded = [1, 2, 3, 4, 6, 7, 8, 9, 10];
    for (let i = 0; i < 20; i += 1) {
      const result = pickEligibleWinner(1, 10, excluded);
      assert.equal(result.winner, 5);
      assert.equal(result.poolSize, 1);
    }
  });

  it('throws when no eligible numbers remain', () => {
    assert.throws(() => pickEligibleWinner(1, 3, [1, 2, 3]), /No quedan números elegibles/);
  });

  it('throws on invalid range', () => {
    assert.throws(() => buildEligiblePool(10, 10, []), /rango/i);
    assert.throws(() => buildEligiblePool(1, 250, []), /máximo/i);
  });
});
