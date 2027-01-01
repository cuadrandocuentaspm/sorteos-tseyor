'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Download,
  Share2,
} from 'lucide-react';
import { toPng } from 'html-to-image';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { GroupStatistics, StatisticsReport } from '@/lib/stats';
import ThemeToggle from './ThemeToggle';

interface StatsApiResponse {
  configured: boolean;
  selectedYear: string;
  availableYears: number[];
  report: StatisticsReport;
}

interface StatsViewProps {
  embed?: boolean;
  yearOverride?: string;
  refreshKey?: number;
}

export default function StatsView({ embed = false, yearOverride, refreshKey = 0 }: StatsViewProps) {
  const [data, setData] = useState<StatsApiResponse | null>(null);
  const [selectedYear, setSelectedYear] = useState<string>(String(new Date().getFullYear()));
  const effectiveYear = yearOverride ?? selectedYear;
  const [groupKey, setGroupKey] = useState<'withoutExclusion' | 'withExclusion'>('withoutExclusion');
  const [viewMode, setViewMode] = useState<'numbers' | 'blocks'>('numbers');
  const [exportBusy, setExportBusy] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const chartCardRef = useRef<HTMLDivElement | null>(null);

  const loadStats = useCallback(async (year: string) => {
    const res = await fetch(`/api/public/stats?year=${encodeURIComponent(year)}`, {
      cache: 'no-store',
    });
    if (!res.ok) return;
    const json = (await res.json()) as StatsApiResponse;
    setData(json);
  }, []);

  useEffect(() => {
    void loadStats(effectiveYear);
  }, [loadStats, effectiveYear, refreshKey]);

  const activeGroup: GroupStatistics | null = data ? data.report[groupKey] : null;
  const chartData = activeGroup
    ? viewMode === 'numbers'
      ? activeGroup.frequencies.map((f) => ({
          name: f.label,
          observado: f.observed,
          esperado: f.expected,
        }))
      : activeGroup.blocks.map((b) => ({
          name: b.label,
          observado: b.observed,
          esperado: b.expected,
        }))
    : [];

  const activeChi = viewMode === 'numbers' ? activeGroup?.chiSquare : activeGroup?.blockChiSquare;
  const activeDf = viewMode === 'numbers' ? activeGroup?.df : activeGroup?.blockDf;
  const activeP = viewMode === 'numbers' ? activeGroup?.pValue : activeGroup?.blockPValue;
  const activeLowExpected =
    viewMode === 'numbers'
      ? activeGroup?.lowExpectedWarning ?? false
      : activeGroup?.blockLowExpectedWarning ?? false;
  const activeInterpretation =
    viewMode === 'numbers' ? activeGroup?.interpretation : activeGroup?.blockInterpretation;
  const referenceExpected =
    viewMode === 'numbers'
      ? activeGroup?.expectedPerNumber ?? 0
      : activeGroup && activeGroup.blocks.length > 0
      ? Number((activeGroup.sampleSize / activeGroup.blocks.length).toFixed(2))
      : 0;

  const balanceStatus =
    !activeGroup || activeGroup.sampleSize === 0 || activeP === null || activeP === undefined
      ? { label: 'Sin datos aún', colorClass: 'text-slate-300' }
      : activeP >= 0.1
      ? { label: 'Normal y equilibrado', colorClass: 'text-emerald-300' }
      : activeP >= 0.05
      ? { label: 'Dentro de lo normal', colorClass: 'text-sky-300' }
      : { label: 'Poco habitual', colorClass: 'text-amber-300' };

  const handleSharePng = async () => {
    const node = chartCardRef.current;
    if (!node) return;
    setExportBusy(true);
    try {
      const isLight =
        typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light';
      const dataUrl = await toPng(node, {
        backgroundColor: isLight ? '#f8fafc' : '#071529',
        pixelRatio: 2,
        cacheBust: true,
      });

      const response = await fetch(dataUrl);
      const blob = await response.blob();
      const fileName = `estadisticas-sorteos-tseyor-${effectiveYear}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        await navigator.share({
          title: 'Estadísticas de Sorteos — TSEYOR',
          text: `Estadísticas de sorteos (${effectiveYear === 'all' ? 'Todos los años' : effectiveYear})`,
          files: [file],
        });
        setShareNote('Gráfica compartida');
      } else {
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = fileName;
        link.click();
        setShareNote('PNG descargado');
      }
      window.setTimeout(() => setShareNote(null), 2600);
    } catch {
      setShareNote('No se pudo generar el PNG');
      window.setTimeout(() => setShareNote(null), 2600);
    } finally {
      setExportBusy(false);
    }
  };

  return (
    <div className={`mx-auto w-full max-w-5xl ${embed ? 'px-2 py-2 sm:px-3' : 'px-4 py-5 sm:px-6 sm:py-7'}`}>
      {!embed && (
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/sello-tseyor.png"
              alt="Sello de TSEYOR"
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 rounded-full shadow-[0_0_16px_rgba(59,125,221,0.35)]"
            />
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                Estadísticas de los sorteos
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-xl border border-sky-400/60 bg-sky-600 px-4 py-2 text-sm font-bold text-white shadow-md transition hover:bg-sky-500"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Volver al sorteo</span>
            </Link>
            <ThemeToggle />
            <Calendar className="h-4 w-4 text-sky-300" />
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              aria-label="Filtrar estadísticas por año"
              className="rounded-xl border border-white/15 bg-slate-900/80 px-3 py-2 text-sm font-medium text-white outline-none focus:border-sky-400"
            >
              {(data?.availableYears ?? [new Date().getFullYear()]).map((yr) => (
                <option key={yr} value={String(yr)}>
                  Año {yr}
                </option>
              ))}
              <option value="all">Todos los años</option>
            </select>
          </div>
        </header>
      )}

      {/* Group switcher (separate without vs with exclusion) */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setGroupKey('withoutExclusion')}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm ${
              groupKey === 'withoutExclusion'
                ? 'border-sky-400/60 bg-sky-500/25 text-sky-100'
                : 'border-white/10 bg-slate-900/60 text-slate-300 hover:bg-white/5'
            }`}
          >
            Sin exclusión ({data?.report.withoutExclusion.sampleSize ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setGroupKey('withExclusion')}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm ${
              groupKey === 'withExclusion'
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-100'
                : 'border-white/10 bg-slate-900/60 text-slate-300 hover:bg-white/5'
            }`}
          >
            Con exclusión ({data?.report.withExclusion.sampleSize ?? 0})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-white/10 bg-slate-900/70 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('numbers')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === 'numbers' ? 'bg-sky-500/30 text-sky-100' : 'text-slate-400'
              }`}
            >
              Por número
            </button>
            <button
              type="button"
              onClick={() => setViewMode('blocks')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === 'blocks' ? 'bg-sky-500/30 text-sky-100' : 'text-slate-400'
              }`}
            >
              Por bloques
            </button>
          </div>

          <button
            type="button"
            disabled={exportBusy || !activeGroup || activeGroup.sampleSize === 0}
            onClick={() => void handleSharePng()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/20 px-3 py-2 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/30 disabled:opacity-45"
          >
            {typeof navigator !== 'undefined' && 'share' in navigator ? (
              <Share2 className="h-3.5 w-3.5" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{shareNote ?? (exportBusy ? 'Generando…' : 'Compartir PNG')}</span>
          </button>
        </div>
      </div>

      {/* Shareable capture card */}
      <div
        ref={chartCardRef}
        className="stats-capture-card rounded-3xl border border-sky-400/20 bg-[#071529] p-5 shadow-2xl sm:p-6"
      >
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/sello-tseyor.png"
              alt="Sello de TSEYOR"
              width={40}
              height={40}
              className="h-10 w-10 shrink-0 rounded-full"
            />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky-300">
                TSEYOR · Estadísticas ({effectiveYear === 'all' ? 'Histórico' : effectiveYear})
              </p>
              <h2 className="text-lg font-bold text-white">
                {groupKey === 'withoutExclusion'
                  ? 'Sorteos sin exclusión de repetidos'
                  : 'Sorteos con exclusión de últimos ganadores'}
                {' · '}
                {viewMode === 'numbers' ? 'Frecuencia por número' : 'Vista agrupada por bloques'}
              </h2>
            </div>
          </div>
          <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-200">
            n = {activeGroup?.sampleSize ?? 0} sorteos
          </span>
        </div>

        {/* KPI cards */}
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-3">
            <p className="text-[11px] text-slate-400">Sorteos válidos</p>
            <p className="mt-0.5 text-xl font-extrabold text-white">
              {activeGroup?.sampleSize ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-3">
            <p className="text-[11px] text-slate-400">Media esperada</p>
            <p className="mt-0.5 text-xl font-extrabold text-sky-200">
              {referenceExpected.toFixed(2)}
            </p>
            <p className="text-[10px] text-slate-400">
              {viewMode === 'numbers' ? 'veces por número' : 'veces por bloque'}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-3">
            <p className="text-[11px] text-slate-400">Equilibrio del azar</p>
            <p className={`mt-1 text-sm font-extrabold sm:text-base ${balanceStatus.colorClass}`}>
              {balanceStatus.label}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-3">
            <p className="text-[11px] text-slate-400">Índice de azar (p)</p>
            <p className="mt-0.5 text-xl font-extrabold text-emerald-300">
              {activeP !== null && activeP !== undefined ? activeP.toFixed(3) : '—'}
            </p>
            <p className="text-[10px] text-slate-400">≥ 0,05 es normal</p>
          </div>
        </div>

        {/* E < 5 warning */}
        {activeGroup && activeGroup.sampleSize > 0 && activeLowExpected && (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-400/35 bg-amber-500/12 px-4 py-3 text-xs text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <p>
              Todavía hay pocos sorteos por número (media menor que 5). Cambia a <strong>«Por bloques»</strong> para ver mejor si el reparto está equilibrado.
            </p>
          </div>
        )}

        {/* Chart */}
        {activeGroup && activeGroup.sampleSize > 0 ? (
          <div className="h-[290px] w-full sm:h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 8 }}>
                <CartesianGrid stroke="rgba(148,163,184,0.14)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#cbd5e1', fontSize: 11 }}
                  axisLine={{ stroke: 'rgba(148,163,184,0.25)' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#cbd5e1', fontSize: 11 }}
                  axisLine={{ stroke: 'rgba(148,163,184,0.25)' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid rgba(56,189,248,0.35)',
                    borderRadius: '12px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                {referenceExpected > 0 && (
                  <ReferenceLine
                    y={referenceExpected}
                    stroke="#f59e0b"
                    strokeDasharray="5 4"
                    label={{
                      value: `E=${referenceExpected}`,
                      fill: '#fbbf24',
                      fontSize: 11,
                      position: 'insideTopRight',
                    }}
                  />
                )}
                <Bar
                  dataKey="observado"
                  name="Veces salido"
                  fill={groupKey === 'withoutExclusion' ? '#38bdf8' : '#f59e0b'}
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex h-[240px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 text-center text-sm text-slate-400">
            <p>Aún no hay sorteos válidos en esta categoría.</p>
          </div>
        )}

        {activeGroup && activeInterpretation && (
          <div className="mt-4 space-y-2.5">
            <p className="rounded-xl border border-white/8 bg-slate-900/60 px-4 py-2.5 text-xs text-slate-300">
              {activeInterpretation}
            </p>
            <details className="rounded-xl border border-white/8 bg-slate-900/40 px-4 py-2 text-xs text-slate-400">
              <summary className="cursor-pointer select-none font-semibold text-sky-300 hover:text-sky-200">
                Ver detalle técnico χ²
              </summary>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-slate-300">
                <span>
                  χ² = <strong>{activeChi !== null && activeChi !== undefined ? activeChi.toFixed(4) : '—'}</strong>
                </span>
                <span>
                  grados de libertad (gl) = <strong>{activeDf ?? 0}</strong>
                </span>
                <span>
                  p = <strong>{activeP !== null && activeP !== undefined ? activeP.toFixed(4) : '—'}</strong>
                </span>
                <span>
                  frecuencia esperada media = <strong>{referenceExpected.toFixed(2)}</strong>
                </span>
              </div>
            </details>
          </div>
        )}
      </div>

      {/* Explanatory note separating both groups */}
      <p className="mt-4 text-center text-xs text-slate-400">
        Separamos los sorteos normales de los que excluyen ganadores recientes para que la comparación sea justa. Cada ganador se elige en el servidor con aleatoriedad criptográfica.
      </p>
    </div>
  );
}
