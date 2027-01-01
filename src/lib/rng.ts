import { randomInt } from 'node:crypto';

export interface EligibleWinnerResult {
  winner: number;
  eligible: number[];
  poolSize: number;
}

export const MAX_DRAW_RANGE_SPAN = 200;

export function buildEligiblePool(
  minNum: number,
  maxNum: number,
  excludedNumbers: number[]
): number[] {
  if (!Number.isInteger(minNum) || !Number.isInteger(maxNum)) {
    throw new Error('Los límites del sorteo deben ser números enteros.');
  }
  if (minNum < 0 || maxNum <= minNum) {
    throw new Error('El rango del sorteo no es válido (Hasta debe ser mayor que Desde).');
  }
  if (maxNum - minNum + 1 > MAX_DRAW_RANGE_SPAN) {
    throw new Error(`El rango máximo permitido es de ${MAX_DRAW_RANGE_SPAN} números.`);
  }
  const excludedSet = new Set(excludedNumbers);
  const eligible: number[] = [];
  for (let n = minNum; n <= maxNum; n += 1) {
    if (!excludedSet.has(n)) {
      eligible.push(n);
    }
  }
  return eligible;
}

export function pickEligibleWinner(
  minNum: number,
  maxNum: number,
  excludedNumbers: number[]
): EligibleWinnerResult {
  const eligible = buildEligiblePool(minNum, maxNum, excludedNumbers);
  if (eligible.length === 0) {
    throw new Error('No quedan números elegibles tras aplicar las exclusiones.');
  }
  const index = randomInt(0, eligible.length);
  return {
    winner: eligible[index],
    eligible,
    poolSize: eligible.length,
  };
}
