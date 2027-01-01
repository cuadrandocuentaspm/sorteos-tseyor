'use client';

import { Ban } from 'lucide-react';

interface ExcludedTrayProps {
  excludedNumbers: number[];
  windowSize?: number;
}

export default function ExcludedTray({ excludedNumbers, windowSize }: ExcludedTrayProps) {
  if (!excludedNumbers || excludedNumbers.length === 0) return null;

  return (
    <div className="rounded-2xl border border-amber-400/20 bg-amber-500/8 px-4 py-3 backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-amber-200">
          <Ban className="h-4 w-4 text-amber-300" />
          <span>
            Números excluidos en este sorteo
            {windowSize ? ` (últimos ${windowSize} ganadores)` : ''}
          </span>
        </div>
        <span className="excluded-count-label text-[11px] font-semibold text-amber-200/90">
          {excludedNumbers.length} {excludedNumbers.length === 1 ? 'excluido' : 'excluidos'}
        </span>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {excludedNumbers.map((num) => (
          <span
            key={num}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-amber-300/35 bg-slate-900/80 text-sm font-bold text-amber-200 line-through decoration-amber-400/80 decoration-2 shadow-inner"
            title={`Número ${num} excluido`}
          >
            {num}
          </span>
        ))}
      </div>
    </div>
  );
}
