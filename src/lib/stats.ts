export interface StatDrawInput {
  id: string;
  draw_year: number;
  min_num: number;
  max_num: number;
  winner_num: number;
  excluded_numbers: number[];
  created_at: string;
}

export interface FrequencyBin {
  number: number;
  label: string;
  observed: number;
  expected: number;
  percentage: number;
}

export interface BlockBin {
  label: string;
  from: number;
  to: number;
  observed: number;
  expected: number;
  percentage: number;
}

export interface GroupStatistics {
  sampleSize: number;
  minNum: number;
  maxNum: number;
  categories: number;
  expectedPerNumber: number;
  chiSquare: number | null;
  df: number;
  pValue: number | null;
  lowExpectedWarning: boolean;
  interpretation: string;
  frequencies: FrequencyBin[];
  blocks: BlockBin[];
  blockExpectedMin: number;
  blockChiSquare: number | null;
  blockDf: number;
  blockPValue: number | null;
  blockLowExpectedWarning: boolean;
  blockInterpretation: string;
  mostFrequent: Array<{ number: number; count: number }>;
  neverDrawnCount: number;
}

export interface StatisticsReport {
  totalValidDraws: number;
  withoutExclusion: GroupStatistics;
  withExclusion: GroupStatistics;
  recentWinners: Array<{
    id: string;
    winner_num: number;
    draw_year: number;
    hadExclusion: boolean;
    excludedCount: number;
    min_num: number;
    max_num: number;
    created_at: string;
  }>;
}

/** Lanczos approximation of ln(Gamma(z)) for z > 0 */
function logGamma(z: number): number {
  const coeffs = [
    76.18009172947146,
    -86.50532032941677,
    24.01409824083091,
    -1.231739572450155,
    0.001208650973866179,
    -0.000005395239384953,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < coeffs.length; j += 1) {
    y += 1;
    ser += coeffs[j] / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

/** Regularized lower incomplete gamma P(a, x) via series expansion */
function lowerIncompleteGammaP(a: number, x: number): number {
  const gln = logGamma(a);
  let ap = a;
  let sum = 1 / a;
  let del = sum;
  for (let n = 1; n <= 200; n += 1) {
    ap += 1;
    del *= x / ap;
    sum += del;
    if (Math.abs(del) < Math.abs(sum) * 1e-12) {
      return sum * Math.exp(-x + a * Math.log(x) - gln);
    }
  }
  return sum * Math.exp(-x + a * Math.log(x) - gln);
}

/** Regularized upper incomplete gamma Q(a, x) = 1 - P(a, x) */
export function upperIncompleteGammaQ(a: number, x: number): number {
  if (x <= 0 || a <= 0) return 1;
  if (x < a + 1) {
    return Math.max(0, Math.min(1, 1 - lowerIncompleteGammaP(a, x)));
  }
  // Modified Lentz continued fraction
  const gln = logGamma(a);
  const fpmin = 1e-30;
  let b = x + 1 - a;
  let c = 1 / fpmin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = b + an / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - gln) * h));
}

export function chiSquarePValue(chiSquare: number, df: number): number | null {
  if (!Number.isFinite(chiSquare) || !Number.isFinite(df) || df <= 0 || chiSquare < 0) {
    return null;
  }
  return upperIncompleteGammaQ(df / 2, chiSquare / 2);
}

function interpretPValue(pValue: number | null, lowExpectedWarning: boolean, sampleSize: number): string {
  if (sampleSize === 0) {
    return 'Todavía no hay sorteos en esta categoría.';
  }
  if (pValue === null) {
    return 'Aún no hay suficientes datos para comprobar el reparto.';
  }
  const suffix = lowExpectedWarning
    ? ' (Con pocos sorteos este dato es solo orientativo.)'
    : '';
  if (pValue >= 0.1) {
    return `Los resultados salen repartidos de forma normal y aleatoria (p = ${pValue.toFixed(3)}).${suffix}`;
  }
  if (pValue >= 0.05) {
    return `Hay pequeñas diferencias entre números, algo normal en el azar (p = ${pValue.toFixed(3)}).${suffix}`;
  }
  return `Algunos números han salido más de lo habitual; con pocos sorteos puede ocurrir por puro azar (p = ${pValue.toFixed(3)}).${suffix}`;
}

export function computeGroupStats(draws: StatDrawInput[], useExpectedByExclusion = false): GroupStatistics {
  if (draws.length === 0) {
    return {
      sampleSize: 0,
      minNum: 1,
      maxNum: 40,
      categories: 40,
      expectedPerNumber: 0,
      chiSquare: null,
      df: 0,
      pValue: null,
      lowExpectedWarning: true,
      interpretation: 'Todavía no hay sorteos en esta categoría.',
      frequencies: [],
      blocks: [],
      blockExpectedMin: 0,
      blockChiSquare: null,
      blockDf: 0,
      blockPValue: null,
      blockLowExpectedWarning: true,
      blockInterpretation: 'Todavía no hay sorteos en esta categoría.',
      mostFrequent: [],
      neverDrawnCount: 40,
    };
  }

  let minNum = draws[0].min_num;
  let maxNum = draws[0].max_num;
  for (const d of draws) {
    if (d.min_num < minNum) minNum = d.min_num;
    if (d.max_num > maxNum) maxNum = d.max_num;
  }
  // Ensure winner_num is inside range just in case
  for (const d of draws) {
    if (d.winner_num < minNum) minNum = d.winner_num;
    if (d.winner_num > maxNum) maxNum = d.winner_num;
  }

  const categories = maxNum - minNum + 1;
  const observedCounts = new Map<number, number>();
  const expectedCounts = new Map<number, number>();
  for (let n = minNum; n <= maxNum; n += 1) {
    observedCounts.set(n, 0);
    expectedCounts.set(n, 0);
  }

  for (const d of draws) {
    observedCounts.set(d.winner_num, (observedCounts.get(d.winner_num) ?? 0) + 1);
    if (useExpectedByExclusion) {
      const excluded = new Set(Array.isArray(d.excluded_numbers) ? d.excluded_numbers : []);
      const eligible: number[] = [];
      for (let n = d.min_num; n <= d.max_num; n += 1) {
        if (!excluded.has(n)) eligible.push(n);
      }
      if (eligible.length > 0) {
        const weight = 1 / eligible.length;
        for (const n of eligible) {
          expectedCounts.set(n, (expectedCounts.get(n) ?? 0) + weight);
        }
      }
    } else {
      const span = d.max_num - d.min_num + 1;
      if (span > 0) {
        const weight = 1 / span;
        for (let n = d.min_num; n <= d.max_num; n += 1) {
          expectedCounts.set(n, (expectedCounts.get(n) ?? 0) + weight);
        }
      }
    }
  }

  const sampleSize = draws.length;
  const expectedPerNumber = categories > 0 ? sampleSize / categories : 0;

  let chiSquareSum = 0;
  let minExpected = Infinity;
  let neverDrawnCount = 0;
  let activeCategories = 0;
  const frequencies: FrequencyBin[] = [];

  for (let n = minNum; n <= maxNum; n += 1) {
    const obs = observedCounts.get(n) ?? 0;
    const exp = expectedCounts.get(n) ?? 0;
    if (obs === 0) neverDrawnCount += 1;
    if (exp > 0) {
      activeCategories += 1;
      if (exp < minExpected) minExpected = exp;
      chiSquareSum += ((obs - exp) * (obs - exp)) / exp;
    }
    frequencies.push({
      number: n,
      label: String(n),
      observed: obs,
      expected: Number(exp.toFixed(3)),
      percentage: Number(((obs / sampleSize) * 100).toFixed(2)),
    });
  }

  const df = Math.max(0, activeCategories - 1);
  const chiSquare = df > 0 ? Number(chiSquareSum.toFixed(4)) : null;
  const pValue = chiSquare !== null ? chiSquarePValue(chiSquare, df) : null;
  const lowExpectedWarning = !Number.isFinite(minExpected) || minExpected < 5;

  // Compute balanced contiguous blocks aiming for E_block >= 5 when possible (2..8 blocks)
  const targetBlockCount =
    categories <= 4
      ? Math.min(2, categories)
      : Math.max(2, Math.min(8, Math.floor(sampleSize / 5) || 4, Math.floor(categories / 2)));

  const blocks: BlockBin[] = [];
  const baseSize = Math.floor(categories / targetBlockCount);
  const remainder = categories % targetBlockCount;
  let cursor = minNum;
  let blockChiSum = 0;
  let blockExpectedMin = Infinity;
  let activeBlocks = 0;

  for (let i = 0; i < targetBlockCount; i += 1) {
    const size = baseSize + (i < remainder ? 1 : 0);
    const from = cursor;
    const to = cursor + size - 1;
    cursor = to + 1;

    let obs = 0;
    let exp = 0;
    for (let n = from; n <= to; n += 1) {
      obs += observedCounts.get(n) ?? 0;
      exp += expectedCounts.get(n) ?? 0;
    }
    if (exp > 0) {
      activeBlocks += 1;
      if (exp < blockExpectedMin) blockExpectedMin = exp;
      blockChiSum += ((obs - exp) * (obs - exp)) / exp;
    }
    blocks.push({
      label: from === to ? `${from}` : `${from}–${to}`,
      from,
      to,
      observed: obs,
      expected: Number(exp.toFixed(2)),
      percentage: Number(((obs / sampleSize) * 100).toFixed(2)),
    });
  }

  const blockDf = Math.max(0, activeBlocks - 1);
  const blockChiSquare = blockDf > 0 ? Number(blockChiSum.toFixed(4)) : null;
  const blockPValue = blockChiSquare !== null ? chiSquarePValue(blockChiSquare, blockDf) : null;
  const blockLowExpectedWarning = !Number.isFinite(blockExpectedMin) || blockExpectedMin < 5;

  const mostFrequent = [...frequencies]
    .filter((f) => f.observed > 0)
    .sort((a, b) => b.observed - a.observed || a.number - b.number)
    .slice(0, 5)
    .map((f) => ({ number: f.number, count: f.observed }));

  return {
    sampleSize,
    minNum,
    maxNum,
    categories,
    expectedPerNumber: Number(expectedPerNumber.toFixed(2)),
    chiSquare,
    df,
    pValue: pValue !== null ? Number(pValue.toFixed(4)) : null,
    lowExpectedWarning,
    interpretation: interpretPValue(pValue, lowExpectedWarning, sampleSize),
    frequencies,
    blocks,
    blockExpectedMin: Number.isFinite(blockExpectedMin) ? Number(blockExpectedMin.toFixed(2)) : 0,
    blockChiSquare,
    blockDf,
    blockPValue: blockPValue !== null ? Number(blockPValue.toFixed(4)) : null,
    blockLowExpectedWarning,
    blockInterpretation: interpretPValue(blockPValue, blockLowExpectedWarning, sampleSize),
    mostFrequent,
    neverDrawnCount,
  };
}

export function buildStatisticsReport(validDraws: StatDrawInput[]): StatisticsReport {
  const withoutExclusionDraws = validDraws.filter(
    (d) => !Array.isArray(d.excluded_numbers) || d.excluded_numbers.length === 0
  );
  const withExclusionDraws = validDraws.filter(
    (d) => Array.isArray(d.excluded_numbers) && d.excluded_numbers.length > 0
  );

  return {
    totalValidDraws: validDraws.length,
    withoutExclusion: computeGroupStats(withoutExclusionDraws, false),
    withExclusion: computeGroupStats(withExclusionDraws, true),
    recentWinners: [...validDraws]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 15)
      .map((d) => ({
        id: d.id,
        winner_num: d.winner_num,
        draw_year: d.draw_year,
        hadExclusion: Array.isArray(d.excluded_numbers) && d.excluded_numbers.length > 0,
        excludedCount: Array.isArray(d.excluded_numbers) ? d.excluded_numbers.length : 0,
        min_num: d.min_num,
        max_num: d.max_num,
        created_at: d.created_at,
      })),
  };
}
