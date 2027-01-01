import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Computes numbers to exclude based on the last `windowSize` valid completed/closed
 * non-deleted draws whose winners fall inside [minNum, maxNum].
 */
export async function computeExcludedNumbers(
  admin: SupabaseClient,
  minNum: number,
  maxNum: number,
  noRepeatEnabled: boolean,
  noRepeatWindow: number
): Promise<number[]> {
  if (!noRepeatEnabled || noRepeatWindow < 1) return [];

  const { data, error } = await admin
    .from('draws')
    .select('winner_num')
    .in('status', ['completed', 'closed'])
    .is('deleted_at', null)
    .not('winner_num', 'is', null)
    .order('completed_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(Math.min(noRepeatWindow, 50));

  if (error || !data) return [];

  const unique = new Set<number>();
  for (const row of data as Array<{ winner_num: number | null }>) {
    if (
      typeof row.winner_num === 'number' &&
      Number.isInteger(row.winner_num) &&
      row.winner_num >= minNum &&
      row.winner_num <= maxNum
    ) {
      unique.add(row.winner_num);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function extractUniqueYears(years: number[], fallbackYear: number): number[] {
  const set = new Set<number>([fallbackYear]);
  for (const y of years) {
    if (Number.isInteger(y) && y >= 2000 && y <= 2100) {
      set.add(y);
    }
  }
  return Array.from(set).sort((a, b) => b - a);
}
