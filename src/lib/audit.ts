import { getSupabaseAdmin } from './supabase-admin';
import { getYearInTimezone } from './time';

export interface AuditEventInput {
  eventType: string;
  actorName?: string | null;
  drawId?: string | null;
  details?: Record<string, unknown>;
}

export async function logAuditEvent(input: AuditEventInput): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;

  try {
    await admin.from('admin_audit_logs').insert({
      event_type: input.eventType,
      actor_name: input.actorName ?? null,
      draw_id: input.drawId ?? null,
      event_year: getYearInTimezone(),
      details: input.details ?? {},
    });
  } catch {
    // Keep primary draw mutations resilient if audit logging encounters a transient issue.
  }
}
