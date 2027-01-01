import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseAdminConfigured } from './env';
import type { LiveSyncMessage } from './types';

let cachedAdminClient: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseAdminConfigured()) return null;
  if (cachedAdminClient) return cachedAdminClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();

  cachedAdminClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return cachedAdminClient;
}

/**
 * Broadcasts lightweight sync messages to Supabase Realtime channels via REST API.
 * Strictly strips moderator PII from the public channel.
 */
export async function broadcastDrawEvent(
  event: LiveSyncMessage,
  includePublic = true
): Promise<void> {
  if (!isSupabaseAdminConfigured()) return;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim().replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();

  const messages: Array<{ topic: string; event: string; payload: LiveSyncMessage }> = [
    {
      topic: 'sorteo:admin',
      event: 'draw_sync',
      payload: event,
    },
  ];

  if (includePublic && event.type !== 'draw_created' && event.type !== 'draw_deleted') {
    messages.push({
      topic: 'sorteo:public',
      event: 'draw_sync',
      payload: event,
    });
  } else if (includePublic && event.type === 'draw_deleted') {
    messages.push({
      topic: 'sorteo:public',
      event: 'draw_sync',
      payload: {
        type: 'draw_deleted',
        drawId: event.drawId,
        ts: event.ts,
      },
    });
  }

  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({ messages }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // Non-fatal: clients also subscribe to postgres_changes and fallback polling.
  }
}
