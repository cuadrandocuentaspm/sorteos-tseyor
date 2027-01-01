export type DrawStatus = 'draft' | 'running' | 'completed' | 'stopped' | 'closed';

export type SpinMode = 'manual' | 'auto';

export type CloseReason = 'manual' | 'auto_timeout' | 'stopped';

export interface DrawRow {
  id: string;
  title: string | null;
  draw_year: number;
  min_num: number;
  max_num: number;
  pool_size: number;
  excluded_numbers: number[];
  no_repeat_enabled: boolean;
  no_repeat_window: number;
  spin_mode: SpinMode;
  baffles_enabled: boolean;
  winner_num: number | null;
  rng_method: string;
  status: DrawStatus;
  animation_start_ms: number | null;
  animation_duration_ms: number;
  started_by: string | null;
  started_at: string | null;
  completed_at: string | null;
  stopped_by: string | null;
  stopped_at: string | null;
  closed_by: string | null;
  closed_at: string | null;
  close_reason: CloseReason | null;
  deleted_at: string | null;
  deleted_by: string | null;
  delete_reason: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

/** Strictly sanitized draw returned to public/read-only views. No moderator PII. */
export interface PublicDraw {
  id: string;
  title: string | null;
  draw_year: number;
  min_num: number;
  max_num: number;
  pool_size: number;
  excluded_numbers: number[];
  no_repeat_enabled: boolean;
  no_repeat_window: number;
  spin_mode: SpinMode;
  baffles_enabled: boolean;
  winner_num: number | null;
  status: DrawStatus;
  animation_start_ms: number | null;
  animation_duration_ms: number;
  started_at: string | null;
  completed_at: string | null;
  closed_at: string | null;
  version: number;
  created_at: string;
}

export function sanitizePublicDraw(row: DrawRow): PublicDraw {
  return {
    id: row.id,
    title: row.title,
    draw_year: row.draw_year,
    min_num: row.min_num,
    max_num: row.max_num,
    pool_size: row.pool_size,
    excluded_numbers: Array.isArray(row.excluded_numbers) ? row.excluded_numbers : [],
    no_repeat_enabled: Boolean(row.no_repeat_enabled),
    no_repeat_window: row.no_repeat_window,
    spin_mode: row.spin_mode,
    baffles_enabled: Boolean(row.baffles_enabled),
    winner_num:
      row.status === 'stopped' || (row.status === 'running' && row.animation_start_ms === null)
        ? null
        : row.winner_num,
    status: row.status,
    animation_start_ms: row.animation_start_ms !== null ? Number(row.animation_start_ms) : null,
    animation_duration_ms: row.animation_duration_ms,
    started_at: row.started_at,
    completed_at: row.completed_at,
    closed_at: row.closed_at,
    version: row.version,
    created_at: row.created_at,
  };
}

export interface ModeratorLeaseRow {
  id: number;
  holder_name: string | null;
  holder_session_id: string | null;
  draw_id: string | null;
  expires_at: string | null;
  updated_at: string;
}

export interface AuditLogRow {
  id: number;
  event_type: string;
  actor_name: string | null;
  draw_id: string | null;
  event_year: number;
  details: Record<string, unknown>;
  created_at: string;
}

export interface CrankSyncPayload {
  drawId: string;
  angle: number;
  velocity: number;
  updatedAt: number;
  senderId?: string;
}

export interface LiveSyncMessage {
  type:
    | 'draw_created'
    | 'draw_started'
    | 'draw_extracting'
    | 'draw_completed'
    | 'draw_stopped'
    | 'draw_closed'
    | 'draw_deleted'
    | 'crank';
  drawId?: string;
  status?: DrawStatus;
  version?: number;
  animationStartMs?: number | null;
  animationDurationMs?: number;
  winnerNum?: number | null;
  spinMode?: SpinMode;
  bafflesEnabled?: boolean;
  crank?: CrankSyncPayload;
  ts: number;
}

export interface AdminSession {
  sessionId: string;
  actorName: string;
  issuedAt: number;
  expiresAt: number;
}
