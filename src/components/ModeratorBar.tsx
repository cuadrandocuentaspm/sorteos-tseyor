'use client';

import { Radio, Square, Users } from 'lucide-react';
import type { DrawRow } from '@/lib/types';

export interface ConnectedModerator {
  sessionId: string;
  actorName: string;
  joinedAt: string;
}

interface ModeratorBarProps {
  moderators: ConnectedModerator[];
  currentActorName: string;
  runningDraw: DrawRow | null;
  onJoinLive: () => void;
  onRequestStop: () => void;
}

export default function ModeratorBar({
  moderators,
  currentActorName,
  runningDraw,
  onJoinLive,
  onRequestStop,
}: ModeratorBarProps) {
  const count = Math.max(1, moderators.length);

  return (
    <div className="space-y-3">
      {/* Connected moderators strip (no hard cap shown) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-400/20 bg-slate-900/65 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-2.5 text-sm">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-500/20 text-sky-300">
            <Users className="h-4 w-4" />
          </span>
          <div>
            <p className="font-semibold text-slate-100">
              Moderadores conectados: <span className="text-sky-300">{count}</span>
            </p>
            <p className="text-xs text-slate-400">Tu sesión: {currentActorName}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {moderators.map((m) => (
            <span
              key={m.sessionId}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-slate-950/70 px-2.5 py-1 text-xs font-medium text-slate-200"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {m.actorName}
            </span>
          ))}
          {moderators.length === 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-slate-950/70 px-2.5 py-1 text-xs font-medium text-slate-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {currentActorName}
            </span>
          )}
        </div>
      </div>

      {/* Live running draw banner */}
      {runningDraw && (
        <div className="flex flex-col gap-3 rounded-2xl border border-emerald-400/40 bg-emerald-500/12 p-4 shadow-[0_0_28px_rgba(16,185,129,0.18)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/25 text-emerald-200">
              <Radio className="h-5 w-5 animate-pulse" />
            </span>
            <div>
              <p className="text-sm font-bold text-emerald-100 sm:text-base">
                Sorteo en uso (iniciado por {runningDraw.started_by || 'Moderador'})
              </p>
              <p className="text-xs text-emerald-200/80">
                {runningDraw.title || `Rango ${runningDraw.min_num}–${runningDraw.max_num}`} · Modo{' '}
                {runningDraw.spin_mode === 'manual' ? 'Manual' : 'Automático'} ·{' '}
                {runningDraw.pool_size} bolas elegibles
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onJoinLive}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/45 bg-emerald-500/25 px-3.5 py-2 text-xs font-semibold text-emerald-50 transition hover:bg-emerald-500/35"
            >
              <Radio className="h-3.5 w-3.5" />
              Unirse en directo
            </button>
            <button
              type="button"
              onClick={onRequestStop}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/50 bg-rose-600/85 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-500"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Cancelar sorteo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
