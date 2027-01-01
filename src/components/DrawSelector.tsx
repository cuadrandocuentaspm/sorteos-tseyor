'use client';

import { Calendar, Radio, Sparkles } from 'lucide-react';
import { formatDateTimeEs } from '@/lib/time';
import type { DrawStatus } from '@/lib/types';

export interface SelectableDrawItem {
  id: string;
  title: string | null;
  draw_year: number;
  min_num: number;
  max_num: number;
  winner_num: number | null;
  status: DrawStatus;
  created_at: string;
  deleted_at?: string | null;
}

interface DrawSelectorProps {
  draws: SelectableDrawItem[];
  activeDraw?: SelectableDrawItem | null;
  selectedDrawId: string | null;
  onSelectDraw: (drawId: string | null) => void;
  availableYears: number[];
  selectedYear: number;
  onSelectYear: (year: number) => void;
  showStatusLabels?: boolean;
  loading?: boolean;
}

function getStatusBadge(status: DrawStatus, deletedAt?: string | null) {
  if (deletedAt) return { label: 'Eliminado', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/30' };
  switch (status) {
    case 'running':
      return { label: 'EN DIRECTO', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' };
    case 'completed':
      return { label: 'Pendiente cierre', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/35' };
    case 'closed':
      return { label: 'Cerrado', cls: 'bg-slate-700/60 text-slate-200 border-slate-500/30' };
    case 'stopped':
      return { label: 'Detenido', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/35' };
    default:
      return { label: 'Borrador', cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30' };
  }
}

export default function DrawSelector({
  draws,
  activeDraw,
  selectedDrawId,
  onSelectDraw,
  availableYears,
  selectedYear,
  onSelectYear,
  showStatusLabels = false,
  loading = false,
}: DrawSelectorProps) {
  const options = activeDraw
    ? [activeDraw, ...draws.filter((d) => d.id !== activeDraw.id)]
    : draws;

  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-sky-400/15 bg-slate-900/55 p-3 backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {activeDraw ? (
          <button
            type="button"
            onClick={() => onSelectDraw(activeDraw.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold tracking-wide transition ${
              selectedDrawId === activeDraw.id
                ? 'border-emerald-300/70 bg-emerald-500/25 text-emerald-100 shadow-[0_0_20px_rgba(16,185,129,0.28)]'
                : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            <Radio className="h-3.5 w-3.5 animate-pulse" />
            <span>EN DIRECTO</span>
          </button>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-200">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Sorteos</span>
          </span>
        )}

        <select
          value={selectedDrawId ?? ''}
          onChange={(e) => {
            onSelectDraw(e.target.value || null);
          }}
          aria-label="Seleccionar sorteo"
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-sky-400/60"
        >
          {options.length === 0 ? (
            <option value="">
              {loading ? 'Cargando sorteos…' : `Sin sorteos registrados en ${selectedYear}`}
            </option>
          ) : (
            <>
              <option value="">Bombo listo (sin sorteo seleccionado)</option>
              {options.map((d) => {
                const title = d.title || `Sorteo ${d.min_num}–${d.max_num}`;
                const winnerPart =
                  d.winner_num !== null && (d.status === 'completed' || d.status === 'closed')
                    ? ` · Bola ${d.winner_num}`
                    : '';
                const statusPart =
                  d.status === 'running'
                    ? ' · EN DIRECTO'
                    : showStatusLabels
                    ? ` · ${getStatusBadge(d.status, d.deleted_at).label}`
                    : '';
                return (
                  <option key={d.id} value={d.id}>
                    {title}
                    {winnerPart}
                    {statusPart} ({formatDateTimeEs(d.created_at)})
                  </option>
                );
              })}
            </>
          )}
        </select>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Calendar className="h-4 w-4 text-sky-300/80" />
        <select
          value={String(selectedYear)}
          onChange={(e) => onSelectYear(Number(e.target.value))}
          aria-label="Filtrar por año"
          className="rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 text-sm font-medium text-sky-100 outline-none transition focus:border-sky-400/60"
        >
          {availableYears.map((year) => (
            <option key={year} value={String(year)}>
              Año {year}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
