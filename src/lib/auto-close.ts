import { logAuditEvent } from './audit';
import { getAutoCloseMinutes } from './env';
import { recordMetric } from './metrics';
import { broadcastDrawEvent, getSupabaseAdmin } from './supabase-admin';
import type { DrawRow } from './types';

export interface AutoCloseResult {
  closedCount: number;
  closedIds: string[];
}

export async function runAutoCloseCheck(): Promise<AutoCloseResult> {
  const admin = getSupabaseAdmin();
  if (!admin) return { closedCount: 0, closedIds: [] };

  const minutes = getAutoCloseMinutes();
  const cutoffIso = new Date(Date.now() - minutes * 60 * 1000).toISOString();

  const { data: candidates, error } = await admin
    .from('draws')
    .select('id, version, completed_at, winner_num, title')
    .eq('status', 'completed')
    .is('deleted_at', null)
    .not('completed_at', 'is', null)
    .lte('completed_at', cutoffIso);

  if (error || !candidates || candidates.length === 0) {
    return { closedCount: 0, closedIds: [] };
  }

  const closedIds: string[] = [];
  const nowIso = new Date().toISOString();

  for (const row of candidates as Array<Pick<DrawRow, 'id' | 'version' | 'completed_at' | 'winner_num' | 'title'>>) {
    const { data: updated, error: updateError } = await admin
      .from('draws')
      .update({
        status: 'closed',
        closed_by: 'Sistema (auto)',
        closed_at: nowIso,
        close_reason: 'auto_timeout',
        version: (row.version ?? 1) + 1,
      })
      .eq('id', row.id)
      .eq('status', 'completed')
      .is('deleted_at', null)
      .select('id, version')
      .maybeSingle();

    if (!updateError && updated) {
      closedIds.push(updated.id);
      await admin
        .from('moderator_leases')
        .update({
          holder_name: null,
          holder_session_id: null,
          draw_id: null,
          expires_at: null,
          updated_at: nowIso,
        })
        .eq('id', 1)
        .eq('draw_id', row.id);

      await logAuditEvent({
        eventType: 'draw_closed_auto',
        actorName: 'Sistema (auto)',
        drawId: updated.id,
        details: {
          reason: 'auto_timeout',
          autoCloseMinutes: minutes,
          winnerNum: row.winner_num,
          completedAt: row.completed_at,
        },
      });

      recordMetric('sorteo.draw_closed', 1, { reason: 'auto_timeout' });

      await broadcastDrawEvent({
        type: 'draw_closed',
        drawId: updated.id,
        status: 'closed',
        version: updated.version,
        ts: Date.now(),
      });
    }
  }

  return { closedCount: closedIds.length, closedIds };
}
