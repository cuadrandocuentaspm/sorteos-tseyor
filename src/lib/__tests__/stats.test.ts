import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildStatisticsReport,
  chiSquarePValue,
  computeGroupStats,
  type StatDrawInput,
} from '../stats.ts';

function makeDraw(
  id: string,
  winner: number,
  excluded: number[] = [],
  minNum = 1,
  maxNum = 10
): StatDrawInput {
  return {
    id,
    draw_year: 2027,
    min_num: minNum,
    max_num: maxNum,
    winner_num: winner,
    excluded_numbers: excluded,
    created_at: new Date('2027-01-01T12:00:00Z').toISOString(),
  };
}

describe('Statistics & Chi-square', () => {
  it('computes accurate p-value for known chi-square values', () => {
    // chi^2 = 0 => p = 1
    assert.ok(Math.abs((chiSquarePValue(0, 5) ?? -1) - 1) < 1e-6);
    // chi^2 = 3.841, df = 1 => p ~ 0.05
    const p1 = chiSquarePValue(3.841459, 1);
    assert.ok(p1 !== null && Math.abs(p1 - 0.05) < 0.002);
    // chi^2 = 16.919, df = 9 => p ~ 0.05
    const p9 = chiSquarePValue(16.919, 9);
    assert.ok(p9 !== null && Math.abs(p9 - 0.05) < 0.002);
  });

  it('flags E < 5 warning for small samples', () => {
    const draws = [makeDraw('1', 1), makeDraw('2', 2), makeDraw('3', 5)];
    const stats = computeGroupStats(draws);
    assert.equal(stats.sampleSize, 3);
    assert.equal(stats.lowExpectedWarning, true);
    assert.ok(stats.blocks.length >= 2);
  });

  it('reports chi^2 = 0 and p = 1 for perfectly uniform distribution', () => {
    const draws: StatDrawInput[] = [];
    let idx = 1;
    for (let round = 0; round < 6; round += 1) {
      for (let n = 1; n <= 4; n += 1) {
        draws.push(makeDraw(String(idx++), n, [], 1, 4));
      }
    }
    const stats = computeGroupStats(draws);
    assert.equal(stats.sampleSize, 24);
    assert.equal(stats.lowExpectedWarning, false);
    assert.equal(stats.chiSquare, 0);
    assert.ok(stats.pValue !== null && stats.pValue > 0.999);
  });

  it('separates draws with and without exclusions properly', () => {
    const report = buildStatisticsReport([
      makeDraw('1', 2, [], 1, 10),
      makeDraw('2', 5, [], 1, 10),
      makeDraw('3', 7, [2, 5], 1, 10),
    ]);
    assert.equal(report.totalValidDraws, 3);
    assert.equal(report.withoutExclusion.sampleSize, 2);
    assert.equal(report.withExclusion.sampleSize, 1);
    assert.equal(report.recentWinners.length, 3);
  });
});
