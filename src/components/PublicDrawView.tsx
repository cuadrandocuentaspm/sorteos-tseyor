'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { toPng } from 'html-to-image';
import {
  BarChart3,
  Camera,
  CheckCircle2,
  Clock,
  Play,
  Radio,
  RotateCcw,
  Share2,
  Trophy,
} from 'lucide-react';
import DrawSelector from './DrawSelector';
import ExcludedTray from './ExcludedTray';
import SphereCanvas, { type RemoteCrankState } from './SphereCanvas';
import ThemeToggle from './ThemeToggle';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { formatDateTimeEs } from '@/lib/time';
import type { LiveSyncMessage, PublicDraw } from '@/lib/types';

interface PublicDrawsPayload {
  configured: boolean;
  activeDraw: PublicDraw | null;
  draws: PublicDraw[];
  availableYears: number[];
  selectedYear: number;
  serverTimeMs: number;
}

interface PublicDrawViewProps {
  embed?: boolean;
}

export default function PublicDrawView({ embed = false }: PublicDrawViewProps) {
  const [payload, setPayload] = useState<PublicDrawsPayload | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedDrawId, setSelectedDrawId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [captureBusy, setCaptureBusy] = useState(false);
  const [captureFeedback, setCaptureFeedback] = useState<string | null>(null);
  const resultCaptureRef = useRef<HTMLDivElement | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [remoteCrank, setRemoteCrank] = useState<RemoteCrankState | null>(null);
  const [liveWinnerOverride, setLiveWinnerOverride] = useState<{
    drawId: string;
    winnerNum: number | null;
    animationStartMs: number | null;
    animationDurationMs: number;
  } | null>(null);
  const [localDemo, setLocalDemo] = useState<{
    spinMode: 'auto' | 'manual';
    status: 'idle' | 'running' | 'completed';
    winnerNum: number | null;
    animationStartMs: number | null;
    animationDurationMs: number;
    completedAt: string | null;
  }>({
    spinMode: 'auto',
    status: 'idle',
    winnerNum: null,
    animationStartMs: null,
    animationDurationMs: 11000,
    completedAt: null,
  });

  const isLocalPreview = Boolean(payload && !payload.configured);

  const startLocalAuto = () => {
    const winnerNum = Math.floor(Math.random() * 40) + 1;
    setLocalDemo({
      spinMode: 'auto',
      status: 'running',
      winnerNum,
      animationStartMs: Date.now(),
      animationDurationMs: 11000,
      completedAt: null,
    });
  };

  const startLocalManual = () => {
    setLocalDemo({
      spinMode: 'manual',
      status: 'running',
      winnerNum: null,
      animationStartMs: null,
      animationDurationMs: 5800,
      completedAt: null,
    });
  };

  const extractLocalManual = () => {
    const winnerNum = Math.floor(Math.random() * 40) + 1;
    setLocalDemo((prev) => ({
      ...prev,
      winnerNum,
      animationStartMs: Date.now(),
      animationDurationMs: 5800,
    }));
  };

  const resetLocalDemo = () => {
    setLocalDemo((prev) => ({
      spinMode: prev.spinMode,
      status: 'idle',
      winnerNum: null,
      animationStartMs: null,
      animationDurationMs: prev.spinMode === 'auto' ? 11000 : 5800,
      completedAt: null,
    }));
  };

  const fetchDraws = useCallback(async (year: number, keepSelection = true) => {
    try {
      const res = await fetch(`/api/public/draws?year=${year}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as PublicDrawsPayload;
      setPayload(data);
      if (typeof data.serverTimeMs === 'number') {
        setServerTimeOffsetMs(data.serverTimeMs - Date.now());
      }
      setSelectedDrawId((prev) => {
        if (data.activeDraw) {
          return data.activeDraw.id;
        }
        if (keepSelection && prev && data.draws.some((d) => d.id === prev)) {
          return prev;
        }
        return data.draws[0]?.id ?? null;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDraws(selectedYear, false);
  }, [fetchDraws, selectedYear]);

  // Fallback polling (slow when idle, faster when a draw is running)
  const isLiveRunning = Boolean(payload?.activeDraw);
  useEffect(() => {
    const intervalMs = isLiveRunning ? 3500 : 18000;
    const id = window.setInterval(() => {
      void fetchDraws(selectedYear, true);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [fetchDraws, selectedYear, isLiveRunning]);

  // Supabase Realtime broadcast + postgres_changes subscription
  const latestFetchRef = useRef(fetchDraws);
  useEffect(() => {
    latestFetchRef.current = fetchDraws;
  }, [fetchDraws]);

  useEffect(() => {
    const supabase = getSupabaseBrowser();
    if (!supabase) return;

    const channel = supabase
      .channel('sorteo:public')
      .on('broadcast', { event: 'draw_sync' }, ({ payload: msg }: { payload: LiveSyncMessage }) => {
        if (!msg) return;
        if (msg.type === 'crank' && msg.crank) {
          setRemoteCrank({
            angle: msg.crank.angle,
            velocity: msg.crank.velocity,
            updatedAt: msg.crank.updatedAt,
          });
          return;
        }
        if (msg.type === 'draw_extracting' && msg.drawId) {
          setLiveWinnerOverride({
            drawId: msg.drawId,
            winnerNum: msg.winnerNum ?? null,
            animationStartMs: msg.animationStartMs ?? null,
            animationDurationMs: msg.animationDurationMs ?? 5500,
          });
        }
        if (msg.type === 'draw_stopped' || msg.type === 'draw_completed' || msg.type === 'draw_closed') {
          setLiveWinnerOverride(null);
        }
        void latestFetchRef.current(selectedYear, true);
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'draws' },
        () => {
          void latestFetchRef.current(selectedYear, true);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selectedYear]);

  const currentDraw = useMemo<PublicDraw | null>(() => {
    if (!payload) return null;
    if (payload.activeDraw && selectedDrawId === payload.activeDraw.id) {
      return payload.activeDraw;
    }
    return payload.draws.find((d) => d.id === selectedDrawId) ?? payload.activeDraw ?? payload.draws[0] ?? null;
  }, [payload, selectedDrawId]);

  const effectiveWinnerNum =
    currentDraw && liveWinnerOverride?.drawId === currentDraw.id
      ? liveWinnerOverride.winnerNum ?? currentDraw.winner_num
      : currentDraw?.winner_num ?? null;

  const effectiveAnimStart =
    currentDraw && liveWinnerOverride?.drawId === currentDraw.id
      ? liveWinnerOverride.animationStartMs ?? currentDraw.animation_start_ms
      : currentDraw?.animation_start_ms ?? null;

  const effectiveAnimDuration =
    currentDraw && liveWinnerOverride?.drawId === currentDraw.id
      ? liveWinnerOverride.animationDurationMs
      : currentDraw?.animation_duration_ms ?? 6000;

  const displayDraw = useMemo<PublicDraw | null>(() => {
    if (isLocalPreview && localDemo.status === 'completed' && localDemo.winnerNum !== null) {
      return {
        id: 'local-demo',
        title: 'Prueba local 1–40',
        draw_year: selectedYear,
        min_num: 1,
        max_num: 40,
        pool_size: 40,
        excluded_numbers: [],
        no_repeat_enabled: false,
        no_repeat_window: 0,
        spin_mode: localDemo.spinMode,
        baffles_enabled: true,
        winner_num: localDemo.winnerNum,
        status: 'completed',
        animation_start_ms: localDemo.animationStartMs,
        animation_duration_ms: localDemo.animationDurationMs,
        started_at: localDemo.animationStartMs ? new Date(localDemo.animationStartMs).toISOString() : null,
        completed_at: localDemo.completedAt,
        closed_at: null,
        version: 1,
        created_at: localDemo.completedAt ?? new Date().toISOString(),
      };
    }
    return currentDraw;
  }, [isLocalPreview, localDemo, selectedYear, currentDraw]);

  const handleShare = async () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.origin + '/' : '';
    const title = 'Sorteos en Directo — TSEYOR';
    const text =
      currentDraw && currentDraw.winner_num !== null && currentDraw.status !== 'running'
        ? `Resultado del sorteo TSEYOR${currentDraw.title ? ` (${currentDraw.title})` : ''}: bola ganadora ${currentDraw.winner_num}.`
        : 'Sigue el sorteo en directo de TSEYOR con bombo 3D transparente.';

    if (navigator.share) {
      try {
        await navigator.share({ title, text, url: shareUrl });
        return;
      } catch {
        // user cancelled
      }
    }

    try {
      await navigator.clipboard.writeText(`${text} ${shareUrl}`);
      setShareFeedback('Enlace copiado');
      window.setTimeout(() => setShareFeedback(null), 2400);
    } catch {
      setShareFeedback('No se pudo copiar');
      window.setTimeout(() => setShareFeedback(null), 2400);
    }
  };

  const handleShareCapture = async () => {
    const node = resultCaptureRef.current;
    if (!node || !displayDraw || displayDraw.winner_num === null) return;
    setCaptureBusy(true);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      const isLight =
        typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light';
      const dataUrl = await toPng(node, {
        backgroundColor: isLight ? '#f4f8fe' : '#07142b',
        pixelRatio: 2,
        cacheBust: true,
      });

      const response = await fetch(dataUrl);
      const blob = await response.blob();
      const fileName = `sorteo-tseyor-bola-${displayDraw.winner_num}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });
      const title = 'Resultado Sorteo TSEYOR';
      const text = `Resultado del sorteo TSEYOR${displayDraw.title ? ` (${displayDraw.title})` : ''}: bola ganadora ${displayDraw.winner_num}.`;

      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        await navigator.share({ title, text, files: [file] });
        setCaptureFeedback('Captura compartida');
      } else {
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = fileName;
        link.click();
        setCaptureFeedback('PNG descargado');
      }
      window.setTimeout(() => setCaptureFeedback(null), 2600);
    } catch {
      setCaptureFeedback('No se pudo capturar');
      window.setTimeout(() => setCaptureFeedback(null), 2600);
    } finally {
      setCaptureBusy(false);
    }
  };

  return (
    <div className={`mx-auto w-full max-w-4xl ${embed ? 'px-2 py-2 sm:px-3' : 'px-4 py-5 sm:px-6 sm:py-7'}`}>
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
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-sky-300/90">
                TSEYOR · EN DIRECTO
              </p>
              <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                Sorteos en Directo
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/30 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/25 sm:text-sm"
            >
              <Share2 className="h-4 w-4" />
              <span>{shareFeedback ?? 'Compartir'}</span>
            </button>
            <Link
              href="/estadisticas"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/70 px-3 py-2 text-xs font-semibold text-slate-100 transition hover:border-sky-400/40 hover:text-sky-200 sm:text-sm"
            >
              <BarChart3 className="h-4 w-4 text-sky-300" />
              <span>Estadísticas</span>
            </Link>
          </div>
        </header>
      )}

      {/* Local-only interactive physics simulator when Supabase env vars are not configured */}
      {isLocalPreview && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-400/35 bg-sky-500/12 p-4 text-sm text-sky-100">
          <div>
            <p className="font-bold">Simulador local (solo sin Supabase)</p>
            <p className="mt-0.5 text-xs text-sky-200/80">
              Prueba la gravedad, la rampa 3D, la manivela y la captura PNG antes de subirlo a Vercel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-white/15 bg-slate-950/60 p-0.5">
              <button
                type="button"
                onClick={() =>
                  setLocalDemo({
                    spinMode: 'auto',
                    status: 'idle',
                    winnerNum: null,
                    animationStartMs: null,
                    animationDurationMs: 11000,
                    completedAt: null,
                  })
                }
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  localDemo.spinMode === 'auto'
                    ? 'bg-sky-500/35 text-sky-50'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Automático
              </button>
              <button
                type="button"
                onClick={() => startLocalManual()}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  localDemo.spinMode === 'manual'
                    ? 'bg-sky-500/35 text-sky-50'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Manual
              </button>
            </div>

            {localDemo.spinMode === 'auto' ? (
              <button
                type="button"
                onClick={() => startLocalAuto()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/30"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Probar sorteo automático</span>
              </button>
            ) : localDemo.status === 'running' && localDemo.animationStartMs === null ? (
              <button
                type="button"
                onClick={() => extractLocalManual()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/30"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Extraer bola</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => startLocalManual()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/30"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Iniciar giro manual</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => resetLocalDemo()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/70 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800/80"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reiniciar</span>
            </button>
          </div>
        </div>
      )}

      {/* Draw selector */}
      <div className="mb-4">
        <DrawSelector
          draws={payload?.draws ?? []}
          activeDraw={payload?.activeDraw ?? null}
          selectedDrawId={currentDraw?.id ?? null}
          onSelectDraw={(id) => setSelectedDrawId(id)}
          availableYears={payload?.availableYears ?? [selectedYear]}
          selectedYear={selectedYear}
          onSelectYear={(yr) => setSelectedYear(yr)}
        />
      </div>

      {/* Live indicator banner */}
      {currentDraw?.status === 'running' && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-emerald-100 shadow-[0_0_24px_rgba(16,185,129,0.2)]">
          <div className="flex items-center gap-2.5 text-sm font-bold">
            <Radio className="h-4 w-4 animate-pulse text-emerald-300" />
            <span>Sorteo en directo</span>
          </div>
          <span className="text-xs text-emerald-200/90">
            {effectiveAnimStart !== null ? 'Extrayendo bola ganadora…' : 'Mezclando las bolas'}
          </span>
        </div>
      )}

      {/* Shareable capture region: 3D Drum + Excluded Tray + Winner Card */}
      <div ref={resultCaptureRef} className="rounded-3xl">
        {/* Main 3D Drum */}
        <SphereCanvas
          minNum={isLocalPreview ? 1 : currentDraw?.min_num ?? 1}
          maxNum={isLocalPreview ? 40 : currentDraw?.max_num ?? 40}
          excludedNumbers={isLocalPreview ? [] : currentDraw?.excluded_numbers ?? []}
          status={isLocalPreview ? localDemo.status : currentDraw?.status ?? 'idle'}
          spinMode={isLocalPreview ? localDemo.spinMode : currentDraw?.spin_mode ?? 'manual'}
          bafflesEnabled={isLocalPreview ? true : currentDraw?.baffles_enabled ?? true}
          winnerNum={isLocalPreview ? localDemo.winnerNum : effectiveWinnerNum}
          animationStartMs={isLocalPreview ? localDemo.animationStartMs : effectiveAnimStart}
          animationDurationMs={isLocalPreview ? localDemo.animationDurationMs : effectiveAnimDuration}
          serverTimeOffsetMs={isLocalPreview ? 0 : serverTimeOffsetMs}
          interactive={isLocalPreview && localDemo.spinMode === 'manual'}
          remoteCrankState={isLocalPreview ? null : remoteCrank}
          onAnimationComplete={
            isLocalPreview
              ? () =>
                  setLocalDemo((prev) =>
                    prev.status === 'running'
                      ? { ...prev, status: 'completed', completedAt: new Date().toISOString() }
                      : prev
                  )
              : undefined
          }
          compact={embed}
          showTutorialHint={isLocalPreview && localDemo.spinMode === 'manual'}
        />

        {/* Excluded numbers tray */}
        {!isLocalPreview && currentDraw && currentDraw.excluded_numbers.length > 0 && (
          <div className="mt-4">
            <ExcludedTray
              excludedNumbers={currentDraw.excluded_numbers}
              windowSize={currentDraw.no_repeat_enabled ? currentDraw.no_repeat_window : undefined}
            />
          </div>
        )}

        {/* Result card */}
        {displayDraw &&
          (displayDraw.status === 'completed' || displayDraw.status === 'closed') &&
          displayDraw.winner_num !== null && (
            <div className="winner-result-card mt-4 flex flex-col items-center justify-between gap-4 rounded-3xl border border-sky-400/30 bg-gradient-to-br from-sky-500/18 via-slate-900/80 to-blue-950/75 p-5 shadow-xl sm:flex-row">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-4 border-sky-400 bg-slate-50 text-2xl font-black text-slate-900 shadow-[0_0_25px_rgba(56,189,248,0.45)] sm:h-20 sm:w-20 sm:text-3xl">
                  {displayDraw.winner_num}
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-300">
                    <Trophy className="h-3.5 w-3.5" />
                    <span>Número ganador</span>
                  </div>
                  <p className="mt-0.5 text-lg font-bold text-white">
                    {displayDraw.title || `Sorteo ${displayDraw.min_num}–${displayDraw.max_num}`}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-300">
                    {displayDraw.status === 'closed' ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        <span>
                          Cerrado · {formatDateTimeEs(displayDraw.closed_at || displayDraw.completed_at)}
                        </span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5 text-sky-300" />
                        <span>Finalizado · pendiente de cierre oficial</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-col items-center gap-2 sm:items-end">
                <div className="text-center text-xs text-slate-300 sm:text-right">
                  <p className="font-semibold text-sky-200">
                    Rango {displayDraw.min_num}–{displayDraw.max_num}
                  </p>
                  <p>{displayDraw.pool_size} bolas elegibles</p>
                </div>
                {captureBusy ? (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-100">
                    <img
                      src="/sello-tseyor.png"
                      alt="TSEYOR"
                      width={16}
                      height={16}
                      className="h-4 w-4 rounded-full"
                    />
                    <span>TSEYOR · Resultado oficial</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleShareCapture()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/30"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>{captureFeedback ?? 'Compartir captura'}</span>
                  </button>
                )}
              </div>
            </div>
          )}
      </div>

      {/* Valid public history list */}
      {!embed && (
        <section className="mt-6 rounded-3xl border border-white/10 bg-slate-900/55 p-4 backdrop-blur-md sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">
              Historial público ({selectedYear})
            </h2>
            <Link
              href="/estadisticas"
              className="text-xs font-semibold text-sky-300 transition hover:text-sky-200"
            >
              Ver estadísticas →
            </Link>
          </div>

          {loading ? (
            <p className="py-6 text-center text-sm text-slate-400">Cargando sorteos…</p>
          ) : (payload?.draws.length ?? 0) === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">
              No hay sorteos completados registrados en {selectedYear}.
            </p>
          ) : (
            <div className="divide-y divide-white/8">
              {payload!.draws.map((d) => {
                const isSelected = d.id === currentDraw?.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDrawId(d.id)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left transition ${
                      isSelected ? 'bg-sky-500/15' : 'hover:bg-white/5'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-sky-400/70 bg-slate-50 text-sm font-extrabold text-slate-900">
                        {d.winner_num ?? '—'}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-100">
                          {d.title || `Sorteo ${d.min_num}–${d.max_num}`}
                        </p>
                        <p className="text-xs text-slate-400">
                          {formatDateTimeEs(d.completed_at || d.created_at)} · {d.pool_size} bolas
                          {d.excluded_numbers.length > 0
                            ? ` · ${d.excluded_numbers.length} excl.`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        d.status === 'closed'
                          ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                          : 'border-sky-400/30 bg-sky-500/15 text-sky-200'
                      }`}
                    >
                      {d.status === 'closed' ? 'Cerrado' : 'Completado'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {!embed && (
        <footer className="mt-6 text-center text-xs text-slate-500">
          Sorteos TSEYOR · Selección aleatoria verificable en servidor
        </footer>
      )}
    </div>
  );
}
