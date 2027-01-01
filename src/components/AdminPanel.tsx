'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Download,
  History,
  Lock,
  LogOut,
  Play,
  PlusCircle,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import DrawSelector from './DrawSelector';
import ExcludedTray from './ExcludedTray';
import ModeratorBar, { type ConnectedModerator } from './ModeratorBar';
import SphereCanvas, { type RemoteCrankState } from './SphereCanvas';
import StatsView from './StatsView';
import ThemeToggle from './ThemeToggle';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { formatDateTimeEs, getClientTimezone } from '@/lib/time';
import type {
  AuditLogRow,
  DrawRow,
  LiveSyncMessage,
  ModeratorLeaseRow,
  SpinMode,
} from '@/lib/types';

interface SessionInfo {
  authenticated: boolean;
  actorName: string | null;
  sessionId: string | null;
  authConfigured: boolean;
  supabaseConfigured: boolean;
}

interface AdminDrawsPayload {
  configured: boolean;
  runningDraw: DrawRow | null;
  draws: DrawRow[];
  auditLogs: AuditLogRow[];
  lease: ModeratorLeaseRow | null;
  availableYears: number[];
  selectedYear: number;
  autoCloseMinutes: number;
  serverTimeMs: number;
}

type ModalMode =
  | { kind: 'stop'; step: 1 | 2; draw: DrawRow }
  | { kind: 'delete'; step: 1 | 2; draw: DrawRow }
  | null;

const AUDIT_EVENT_LABELS: Record<string, { label: string; cls: string }> = {
  draw_created: { label: 'Borrador creado', cls: 'border-indigo-400/35 bg-indigo-500/15 text-indigo-200' },
  draw_started: { label: 'Sorteo iniciado', cls: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200' },
  draw_extracting: { label: 'Extracción iniciada', cls: 'border-sky-400/35 bg-sky-500/15 text-sky-200' },
  draw_finalized: { label: 'Ganador obtenido', cls: 'border-sky-400/40 bg-sky-500/20 text-sky-100' },
  draw_closed_manual: { label: 'Sorteo cerrado', cls: 'border-slate-500/35 bg-slate-700/40 text-slate-200' },
  draw_closed_auto: { label: 'Cierre automático', cls: 'border-slate-500/35 bg-slate-700/40 text-slate-300' },
  draw_stopped: { label: 'Sorteo detenido', cls: 'border-amber-400/40 bg-amber-500/15 text-amber-200' },
  draw_deleted: { label: 'Sorteo eliminado', cls: 'border-rose-400/40 bg-rose-500/15 text-rose-200' },
  admin_login: { label: 'Acceso moderador', cls: 'border-white/15 bg-slate-800/70 text-slate-300' },
  admin_logout: { label: 'Salida moderador', cls: 'border-white/15 bg-slate-800/70 text-slate-400' },
  admin_login_failed: { label: 'Acceso fallido', cls: 'border-rose-400/35 bg-rose-500/15 text-rose-200' },
  export_downloaded: { label: 'Exportación descargada', cls: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200' },
};

const DRAW_AUDIT_EVENTS = new Set([
  'draw_created',
  'draw_started',
  'draw_finalized',
  'draw_closed_manual',
  'draw_closed_auto',
  'draw_stopped',
  'draw_deleted',
]);

export default function AdminPanel() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loginName, setLoginName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);

  const [payload, setPayload] = useState<AdminDrawsPayload | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedDrawId, setSelectedDrawId] = useState<string | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [moderators, setModerators] = useState<ConnectedModerator[]>([]);
  const [remoteCrank, setRemoteCrank] = useState<RemoteCrankState | null>(null);
  const [activeTab, setActiveTab] = useState<'history' | 'audit' | 'stats'>('history');
  const [auditFilter, setAuditFilter] = useState<'draws' | 'all'>('draws');
  const tabsSectionRef = useRef<HTMLElement | null>(null);
  const [clientTz, setClientTz] = useState<string>('Europe/Madrid');

  useEffect(() => {
    setClientTz(getClientTimezone());
  }, []);

  // New draw form (no-repeat OFF by default, manual mode by default)
  const [title, setTitle] = useState('');
  const [minNum, setMinNum] = useState('1');
  const [maxNum, setMaxNum] = useState('40');
  const [noRepeatEnabled, setNoRepeatEnabled] = useState(false);
  const [noRepeatWindow, setNoRepeatWindow] = useState('3');
  const [spinMode, setSpinMode] = useState<SpinMode>('manual');

  const [actionMessage, setActionMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Stop & soft-delete modals
  const [modal, setModal] = useState<ModalMode>(null);
  const [modalActorName, setModalActorName] = useState('');
  const [modalReason, setModalReason] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  // Auto-close countdown ticker
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const flash = useCallback((type: 'ok' | 'err', text: string) => {
    setActionMessage({ type, text });
    window.setTimeout(() => {
      setActionMessage((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const fetchSession = useCallback(async () => {
    const res = await fetch('/api/admin/auth/session', { cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json()) as SessionInfo;
    setSession(data);
    if (data.actorName) {
      setLoginName(data.actorName);
    }
  }, []);

  useEffect(() => {
    void fetchSession();
  }, [fetchSession]);

  const fetchAdminData = useCallback(
    async (year: number, keepSelection = true) => {
      const res = await fetch(`/api/admin/draws?year=${year}`, { cache: 'no-store' });
      if (res.status === 401) {
        setSession((prev) => (prev ? { ...prev, authenticated: false } : null));
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as AdminDrawsPayload;
      setPayload(data);
      if (typeof data.serverTimeMs === 'number') {
        setServerTimeOffsetMs(data.serverTimeMs - Date.now());
      }
      setSelectedDrawId((prev) => {
        if (data.runningDraw) return data.runningDraw.id;
        if (keepSelection && prev && data.draws.some((d) => d.id === prev)) return prev;
        return null;
      });
    },
    []
  );

  useEffect(() => {
    if (!session?.authenticated) return;
    void fetchAdminData(selectedYear, false);
  }, [session?.authenticated, selectedYear, fetchAdminData]);

  // Heartbeat every 25s (also runs auto-close check on server)
  useEffect(() => {
    if (!session?.authenticated) return;
    const id = window.setInterval(() => {
      void fetch('/api/admin/session/heartbeat', { method: 'POST' }).then(() => {
        void fetchAdminData(selectedYear, true);
      });
    }, 25000);
    return () => window.clearInterval(id);
  }, [session?.authenticated, selectedYear, fetchAdminData]);

  // Supabase Realtime channels for crank broadcast + admin updates + presence (up to 12 moderators)
  const adminChannelRef = useRef<ReturnType<NonNullable<ReturnType<typeof getSupabaseBrowser>>['channel']> | null>(null);
  const publicChannelRef = useRef<ReturnType<NonNullable<ReturnType<typeof getSupabaseBrowser>>['channel']> | null>(null);
  const latestFetchRef = useRef(fetchAdminData);
  useEffect(() => {
    latestFetchRef.current = fetchAdminData;
  }, [fetchAdminData]);

  useEffect(() => {
    if (!session?.authenticated || !session.sessionId || !session.actorName) return;
    const supabase = getSupabaseBrowser();
    if (!supabase) return;

    const adminChannel = supabase
      .channel('sorteo:admin')
      .on('broadcast', { event: 'draw_sync' }, ({ payload: msg }: { payload: LiveSyncMessage }) => {
        if (!msg) return;
        if (msg.type === 'crank' && msg.crank) {
          if (msg.crank.senderId && msg.crank.senderId === session.sessionId) {
            return;
          }
          setRemoteCrank({
            angle: msg.crank.angle,
            velocity: msg.crank.velocity,
            updatedAt: msg.crank.updatedAt,
          });
          return;
        }
        void latestFetchRef.current(selectedYear, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'draws' }, () => {
        void latestFetchRef.current(selectedYear, true);
      })
      .subscribe();

    const publicChannel = supabase.channel('sorteo:public').subscribe();

    const presenceChannel = supabase.channel('sorteo:moderators', {
      config: { presence: { key: session.sessionId } },
    });

    presenceChannel
      .on('presence', { event: 'sync' }, () => {
        const state = presenceChannel.presenceState<{
          sessionId: string;
          actorName: string;
          joinedAt: string;
        }>();
        const list: ConnectedModerator[] = [];
        Object.values(state).forEach((entries) => {
          const entry = entries[0];
          if (entry && entry.actorName) {
            list.push({
              sessionId: entry.sessionId,
              actorName: entry.actorName,
              joinedAt: entry.joinedAt,
            });
          }
        });
        setModerators(list);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({
            sessionId: session.sessionId,
            actorName: session.actorName,
            joinedAt: new Date().toISOString(),
          });
        }
      });

    adminChannelRef.current = adminChannel;
    publicChannelRef.current = publicChannel;

    return () => {
      adminChannelRef.current = null;
      publicChannelRef.current = null;
      void supabase.removeChannel(adminChannel);
      void supabase.removeChannel(publicChannel);
      void supabase.removeChannel(presenceChannel);
    };
  }, [session?.authenticated, session?.sessionId, session?.actorName, selectedYear]);

  const currentDraw = useMemo<DrawRow | null>(() => {
    if (!payload) return null;
    if (payload.runningDraw && selectedDrawId === payload.runningDraw.id) {
      return payload.runningDraw;
    }
    return payload.draws.find((d) => d.id === selectedDrawId) ?? payload.runningDraw ?? null;
  }, [payload, selectedDrawId]);

  const drawsById = useMemo(() => {
    const map = new Map<string, DrawRow>();
    for (const d of payload?.draws ?? []) {
      map.set(d.id, d);
    }
    if (payload?.runningDraw) {
      map.set(payload.runningDraw.id, payload.runningDraw);
    }
    return map;
  }, [payload?.draws, payload?.runningDraw]);

  const filteredAuditLogs = useMemo(() => {
    const logs = payload?.auditLogs ?? [];
    if (auditFilter === 'all') return logs;
    return logs.filter((l) => DRAW_AUDIT_EVENTS.has(l.event_type));
  }, [payload?.auditLogs, auditFilter]);

  const handleCrankBroadcast = useCallback(
    (angle: number, velocity: number) => {
      const drawId = currentDraw?.id ?? 'preview';
      const msg: LiveSyncMessage = {
        type: 'crank',
        drawId,
        crank: {
          drawId,
          angle,
          velocity,
          updatedAt: Date.now(),
          senderId: session?.sessionId ?? undefined,
        },
        ts: Date.now(),
      };
      void adminChannelRef.current?.send({ type: 'broadcast', event: 'draw_sync', payload: msg });
      if (currentDraw?.status === 'running') {
        void publicChannelRef.current?.send({ type: 'broadcast', event: 'draw_sync', payload: msg });
      }
    },
    [currentDraw?.id, currentDraw?.status, session?.sessionId]
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: loginPassword, actorName: loginName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || 'No se pudo iniciar sesión.');
        return;
      }
      setLoginPassword('');
      await fetchSession();
    } catch {
      setLoginError('Error de conexión con el servidor.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/admin/auth/logout', { method: 'POST' });
    setPayload(null);
    await fetchSession();
  };

  const handleStartNewDraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.actorName) return;
    if (minNum === '' || maxNum === '') {
      flash('err', 'Indica los números Desde y Hasta.');
      return;
    }
    const parsedMin = Number.parseInt(minNum, 10);
    const parsedMax = Number.parseInt(maxNum, 10);
    if (!Number.isFinite(parsedMin) || !Number.isFinite(parsedMax) || parsedMax <= parsedMin) {
      flash('err', 'El número Hasta debe ser mayor que Desde.');
      return;
    }
    const parsedWindow = noRepeatWindow === '' ? 0 : Number.parseInt(noRepeatWindow, 10);
    if (noRepeatEnabled && (!Number.isFinite(parsedWindow) || parsedWindow < 1)) {
      flash('err', 'Indica una ventana de últimos ganadores válida (mínimo 1).');
      return;
    }
    setActionBusy(true);
    try {
      const res = await fetch('/api/admin/draws/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || null,
          minNum: parsedMin,
          maxNum: parsedMax,
          noRepeatEnabled,
          noRepeatWindow: noRepeatEnabled ? parsedWindow : 3,
          spinMode,
          bafflesEnabled: true,
          actorName: session.actorName,
          clientTimezone: getClientTimezone(),
        }),
      });
      const data = await res.json();
      if (res.status === 409) {
        flash('err', data.error || 'Ya hay un sorteo en uso.');
        await fetchAdminData(selectedYear, true);
        if (data.runningDraw?.id) setSelectedDrawId(data.runningDraw.id);
        return;
      }
      if (!res.ok) {
        flash('err', data.error || 'No se pudo iniciar el sorteo.');
        return;
      }
      setTitle('');
      if (data.draw?.id) setSelectedDrawId(data.draw.id);
      flash('ok', spinMode === 'manual' ? 'Sorteo iniciado en modo manual: gira la manivela y extrae la bola.' : 'Sorteo automático en directo.');
      await fetchAdminData(selectedYear, true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleStartDraft = async (draw: DrawRow) => {
    if (!session?.actorName) return;
    setActionBusy(true);
    try {
      const res = await fetch('/api/admin/draws/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drawId: draw.id,
          actorName: session.actorName,
          clientTimezone: getClientTimezone(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash('err', data.error || 'No se pudo iniciar el borrador.');
        return;
      }
      setSelectedDrawId(draw.id);
      flash('ok', 'Sorteo iniciado en directo.');
      await fetchAdminData(selectedYear, true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveDraft = async () => {
    if (minNum === '' || maxNum === '') {
      flash('err', 'Indica los números Desde y Hasta.');
      return;
    }
    const parsedMin = Number.parseInt(minNum, 10);
    const parsedMax = Number.parseInt(maxNum, 10);
    if (!Number.isFinite(parsedMin) || !Number.isFinite(parsedMax) || parsedMax <= parsedMin) {
      flash('err', 'El número Hasta debe ser mayor que Desde.');
      return;
    }
    const parsedWindow = noRepeatWindow === '' ? 0 : Number.parseInt(noRepeatWindow, 10);
    if (noRepeatEnabled && (!Number.isFinite(parsedWindow) || parsedWindow < 1)) {
      flash('err', 'Indica una ventana de últimos ganadores válida (mínimo 1).');
      return;
    }
    setActionBusy(true);
    try {
      const res = await fetch('/api/admin/draws/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || null,
          minNum: parsedMin,
          maxNum: parsedMax,
          noRepeatEnabled,
          noRepeatWindow: noRepeatEnabled ? parsedWindow : 3,
          spinMode,
          bafflesEnabled: true,
          clientTimezone: getClientTimezone(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash('err', data.error || 'No se pudo guardar el borrador.');
        return;
      }
      setTitle('');
      flash('ok', 'Borrador guardado correctamente.');
      await fetchAdminData(selectedYear, true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleExtractBall = async () => {
    if (!payload?.runningDraw) return;
    setActionBusy(true);
    try {
      const res = await fetch('/api/admin/draws/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ drawId: payload.runningDraw.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash('err', data.error || 'No se pudo extraer la bola.');
        return;
      }
      flash('ok', 'Bola en camino por la rampa en zigzag…');
      await fetchAdminData(selectedYear, true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleFinalizeAnimation = useCallback(async () => {
    const running = payload?.runningDraw;
    if (!running || running.status !== 'running' || running.animation_start_ms === null) return;
    const res = await fetch('/api/admin/draws/finalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ drawId: running.id }),
    });
    if (res.ok) {
      setSelectedDrawId(running.id);
      await fetchAdminData(selectedYear, true);
    }
  }, [payload?.runningDraw, selectedYear, fetchAdminData]);

  const handleCloseDraw = async (draw: DrawRow) => {
    if (!session?.actorName) return;
    setActionBusy(true);
    try {
      const res = await fetch('/api/admin/draws/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drawId: draw.id,
          actorName: session.actorName,
          clientTimezone: getClientTimezone(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash('err', data.error || 'No se pudo cerrar el sorteo.');
        return;
      }
      flash('ok', 'Sorteo cerrado y registrado en auditoría.');
      await fetchAdminData(selectedYear, true);
    } finally {
      setActionBusy(false);
    }
  };

  const openStopModal = (draw: DrawRow) => {
    setModal({ kind: 'stop', step: 1, draw });
    setModalActorName(session?.actorName ?? '');
    setModalReason('');
    setModalError(null);
  };

  const openDeleteModal = (draw: DrawRow) => {
    setModal({ kind: 'delete', step: 1, draw });
    setModalActorName(session?.actorName ?? '');
    setModalReason('');
    setModalError(null);
  };

  const submitModalAction = async () => {
    if (!modal) return;
    const trimmedName = modalActorName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 60) {
      setModalError('El nombre del moderador debe tener entre 2 y 60 caracteres.');
      return;
    }
    setModalError(null);
    setActionBusy(true);
    try {
      const url =
        modal.kind === 'stop'
          ? '/api/admin/draws/stop'
          : `/api/admin/draws/${modal.draw.id}/delete`;
      const payloadBody =
        modal.kind === 'stop'
          ? { drawId: modal.draw.id, actorName: trimmedName, reason: modalReason.trim() || null }
          : { actorName: trimmedName, reason: modalReason.trim() || null };

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody),
      });
      const data = await res.json();
      if (!res.ok) {
        setModalError(data.error || 'La operación no pudo completarse.');
        return;
      }
      setModal(null);
      flash(
        'ok',
        modal.kind === 'stop'
          ? `Sorteo detenido por ${trimmedName}. No se registró ganador válido.`
          : `Sorteo archivado (borrado lógico) por ${trimmedName}.`
      );
      await fetchAdminData(selectedYear, true);
    } finally {
      setActionBusy(false);
    }
  };

  // Remaining auto-close countdown for a completed draw
  const autoCloseRemaining = useMemo(() => {
    if (!currentDraw || currentDraw.status !== 'completed' || !currentDraw.completed_at) return null;
    const minutes = payload?.autoCloseMinutes ?? 10;
    const targetMs = new Date(currentDraw.completed_at).getTime() + minutes * 60 * 1000;
    const diffSec = Math.max(0, Math.ceil((targetMs - (nowTick + serverTimeOffsetMs)) / 1000));
    const mm = Math.floor(diffSec / 60);
    const ss = String(diffSec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }, [currentDraw, payload?.autoCloseMinutes, nowTick, serverTimeOffsetMs]);

  if (!session) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center p-6 text-sm text-slate-400">
        Verificando sesión de moderación…
      </div>
    );
  }

  if (!session.authenticated) {
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-10">
        <div className="rounded-3xl border border-sky-400/25 bg-slate-900/75 p-6 shadow-2xl backdrop-blur-md sm:p-8">
          <div className="mb-5 flex items-center gap-3">
            <img
              src="/sello-tseyor.png"
              alt="Sello de TSEYOR"
              width={48}
              height={48}
              className="h-12 w-12 shrink-0 rounded-full shadow-[0_0_18px_rgba(59,125,221,0.4)]"
            />
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-sky-300">
                Acceso restringido
              </p>
              <h1 className="text-xl font-extrabold text-white">Panel de Moderación</h1>
            </div>
          </div>

          {!session.authConfigured && (
            <div className="mb-4 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-100">
              Configura <code>ADMIN_PASSWORD</code> y <code>ADMIN_SESSION_SECRET</code> (mín. 16 caracteres) en el servidor para habilitar el acceso.
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                Tu nombre de moderador
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={loginName}
                onChange={(e) => setLoginName(e.target.value)}
                placeholder="Ej. Ana García"
                className="w-full rounded-xl border border-white/10 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                Clave de administración
              </label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-white/10 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white outline-none focus:border-sky-400"
              />
            </div>

            {loginError && (
              <p className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={loginBusy || !session.authConfigured}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Lock className="h-4 w-4" />
              {loginBusy ? 'Entrando…' : 'Entrar al panel'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const runningDraw = payload?.runningDraw ?? null;
  const activeDrumDraw = runningDraw && selectedDrawId === runningDraw.id ? runningDraw : currentDraw;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-7">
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
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-sky-300">
              TSEYOR · Panel privado
            </p>
            <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
              Gestión de Sorteos en Directo
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('stats');
              tabsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/25"
          >
            <BarChart3 className="h-3.5 w-3.5 text-sky-300" />
            Estadísticas
          </button>
          <ThemeToggle />
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/75 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-rose-400/40 hover:text-rose-200"
          >
            <LogOut className="h-4 w-4" />
            Cerrar sesión
          </button>
        </div>
      </header>

      {actionMessage && (
        <div
          className={`mb-4 rounded-2xl border px-4 py-3 text-sm font-medium ${
            actionMessage.type === 'ok'
              ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-100'
              : 'border-rose-400/35 bg-rose-500/15 text-rose-100'
          }`}
        >
          {actionMessage.text}
        </div>
      )}

      {payload && !payload.configured && (
        <div className="mb-4 rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-sm text-amber-100">
          Supabase aún no está configurado. Añade las variables de entorno y ejecuta{' '}
          <code>supabase/migrations/002_sessions_and_audit.sql</code>.
        </div>
      )}

      <div className="mb-4">
        <ModeratorBar
          moderators={moderators}
          currentActorName={session.actorName ?? 'Moderador'}
          runningDraw={runningDraw}
          onJoinLive={() => runningDraw && setSelectedDrawId(runningDraw.id)}
          onRequestStop={() => runningDraw && openStopModal(runningDraw)}
        />
      </div>

      <div className="mb-4">
        <DrawSelector
          draws={payload?.draws ?? []}
          activeDraw={runningDraw}
          selectedDrawId={selectedDrawId}
          onSelectDraw={(id) => setSelectedDrawId(id)}
          availableYears={payload?.availableYears ?? [selectedYear]}
          selectedYear={selectedYear}
          onSelectYear={(yr) => setSelectedYear(yr)}
          showStatusLabels
          loading={payload === null}
        />
      </div>

      {/* Main grid: 3D Drum + Control Panel */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <SphereCanvas
            minNum={activeDrumDraw?.min_num ?? (minNum === '' ? 1 : Number.parseInt(minNum, 10))}
            maxNum={
              activeDrumDraw?.max_num ??
              (() => {
                const pMin = minNum === '' ? 1 : Number.parseInt(minNum, 10);
                const pMax = maxNum === '' ? 40 : Number.parseInt(maxNum, 10);
                return pMax > pMin ? pMax : pMin + 1;
              })()
            }
            excludedNumbers={activeDrumDraw?.excluded_numbers ?? []}
            status={activeDrumDraw?.status ?? 'idle'}
            spinMode={activeDrumDraw?.spin_mode ?? spinMode}
            bafflesEnabled={true}
            winnerNum={activeDrumDraw?.winner_num ?? null}
            animationStartMs={activeDrumDraw?.animation_start_ms ?? null}
            animationDurationMs={activeDrumDraw?.animation_duration_ms ?? 6000}
            serverTimeOffsetMs={serverTimeOffsetMs}
            interactive
            remoteCrankState={remoteCrank}
            onCrankChange={handleCrankBroadcast}
            onAnimationComplete={() => void handleFinalizeAnimation()}
          />

          {activeDrumDraw && activeDrumDraw.excluded_numbers.length > 0 && (
            <ExcludedTray
              excludedNumbers={activeDrumDraw.excluded_numbers}
              windowSize={
                activeDrumDraw.no_repeat_enabled ? activeDrumDraw.no_repeat_window : undefined
              }
            />
          )}

          {/* Action bar for running manual draw */}
          {runningDraw && runningDraw.animation_start_ms === null && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-400/35 bg-sky-500/15 p-4">
              <div>
                <p className="text-sm font-bold text-sky-100">
                  Gira el bombo con la manivela derecha
                </p>
                <p className="text-xs text-sky-200/80">
                  Cuando hayas mezclado las bolas, pulsa extraer para iniciar la caída en zigzag.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleExtractBall()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-4 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-sky-300 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  Extraer bola
                </button>
                <button
                  type="button"
                  onClick={() => openStopModal(runningDraw)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/50 bg-rose-600/85 px-3.5 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-500"
                >
                  <Square className="h-4 w-4 fill-current" />
                  Cancelar sorteo
                </button>
              </div>
            </div>
          )}

          {/* Completion / pending close banner */}
          {currentDraw && (currentDraw.status === 'completed' || currentDraw.status === 'stopped') && !currentDraw.deleted_at && (
            <div className="flex flex-col gap-3 rounded-2xl border border-sky-400/35 bg-slate-900/80 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-bold text-white">
                  {currentDraw.status === 'completed'
                    ? `Bola ganadora: ${currentDraw.winner_num} · Pendiente de cierre`
                    : `Sorteo detenido por ${currentDraw.stopped_by || 'Moderador'} · Sin ganador`}
                </p>
                <p className="text-xs text-slate-400">
                  {currentDraw.status === 'completed' && autoCloseRemaining
                    ? `Cierre automático en ${autoCloseRemaining} si nadie lo cierra antes.`
                    : 'Pulsa cerrar para archivar y liberar la sesión oficial.'}
                </p>
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleCloseDraw(currentDraw)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                Cerrar sorteo
              </button>
            </div>
          )}
        </div>

        {/* Right column: New Draw / Controls */}
        <div className="lg:col-span-5">
          <div className="rounded-3xl border border-white/10 bg-slate-900/65 p-5 backdrop-blur-md">
            <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-white">
              <PlusCircle className="h-5 w-5 text-sky-300" />
              {runningDraw ? 'Configuración (sorteo en curso)' : 'Crear / Iniciar sorteo nuevo'}
            </h2>

            <form onSubmit={handleStartNewDraw} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Título opcional
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej. Sorteo semanal de enero"
                  className="w-full rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Desde</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={minNum}
                    onChange={(e) => setMinNum(e.target.value.replace(/\D/g, ''))}
                    placeholder="1"
                    className="w-full rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Hasta</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={maxNum}
                    onChange={(e) => setMaxNum(e.target.value.replace(/\D/g, ''))}
                    placeholder="40"
                    className="w-full rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              {/* Spin Mode */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                  Modo de giro
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSpinMode('manual')}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      spinMode === 'manual'
                        ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                        : 'border-white/10 bg-slate-950/50 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Manual (por defecto)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpinMode('auto')}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      spinMode === 'auto'
                        ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                        : 'border-white/10 bg-slate-950/50 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Automático
                  </button>
                </div>
              </div>

              {/* No repeat switch (OFF by default) */}
              <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-3.5">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-200">
                    No repetir los últimos # ganadores
                  </span>
                  <input
                    type="checkbox"
                    checked={noRepeatEnabled}
                    onChange={(e) => setNoRepeatEnabled(e.target.checked)}
                    className="h-4 w-4 accent-sky-400"
                  />
                </label>
                {noRepeatEnabled && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <span className="text-xs text-slate-400">Ventana de últimos ganadores:</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={noRepeatWindow}
                      onChange={(e) => setNoRepeatWindow(e.target.value.replace(/\D/g, ''))}
                      placeholder="3"
                      className="w-20 rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-xs text-white"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                <button
                  type="submit"
                  disabled={actionBusy || Boolean(runningDraw) || !payload?.configured}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Iniciar en directo
                </button>
                <button
                  type="button"
                  disabled={actionBusy || !payload?.configured}
                  onClick={() => void handleSaveDraft()}
                  className="rounded-xl border border-white/15 bg-slate-800/80 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-45"
                >
                  Guardar borrador
                </button>
              </div>
            </form>
          </div>

          {/* Export panel */}
          <div className="mt-4 rounded-3xl border border-white/10 bg-slate-900/55 p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Exportación anual ({selectedYear})
              </p>
              <span className="text-[11px] text-slate-400">Hora local: {clientTz}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={`/api/admin/draws/export?year=${selectedYear}&format=json&tz=${encodeURIComponent(clientTz)}`}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-sky-400/30 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/25"
              >
                <Download className="h-3.5 w-3.5" />
                JSON {selectedYear}
              </a>
              <a
                href={`/api/admin/draws/export?year=${selectedYear}&format=csv&tz=${encodeURIComponent(clientTz)}`}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/25"
              >
                <Download className="h-3.5 w-3.5" />
                CSV {selectedYear}
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs: History, Audit Log & Stats */}
      <section
        ref={tabsSectionRef}
        className="mt-6 rounded-3xl border border-white/10 bg-slate-900/60 p-4 backdrop-blur-md sm:p-5"
      >
        <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              activeTab === 'history'
                ? 'bg-sky-500/25 text-sky-100 border border-sky-400/40'
                : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
            }`}
          >
            <History className="h-4 w-4" />
            Historial completo ({payload?.draws.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              activeTab === 'audit'
                ? 'bg-sky-500/25 text-sky-100 border border-sky-400/40'
                : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
            }`}
          >
            <ClipboardList className="h-4 w-4" />
            Auditoría ({payload?.auditLogs.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('stats')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              activeTab === 'stats'
                ? 'bg-sky-500/25 text-sky-100 border border-sky-400/40'
                : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            Estadísticas
          </button>
        </div>

        {activeTab === 'stats' ? (
          <StatsView
            embed
            yearOverride={String(selectedYear)}
            refreshKey={payload?.draws.length ?? 0}
          />
        ) : activeTab === 'history' ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 pr-3 font-semibold">Sorteo</th>
                  <th className="py-2 pr-3 font-semibold">Estado</th>
                  <th className="py-2 pr-3 font-semibold">Bola</th>
                  <th className="py-2 pr-3 font-semibold">Moderadores / Auditoría</th>
                  <th className="py-2 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {(payload?.draws ?? []).map((d) => (
                  <tr key={d.id} className={d.deleted_at ? 'opacity-55' : ''}>
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-slate-100">
                        {d.title || `Rango ${d.min_num}–${d.max_num}`}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {formatDateTimeEs(d.created_at)} · {d.pool_size} bolas · {d.spin_mode}
                      </p>
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          d.deleted_at
                            ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                            : d.status === 'running'
                            ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                            : d.status === 'stopped'
                            ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                            : d.status === 'completed'
                            ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                            : 'border-slate-500/35 bg-slate-700/40 text-slate-200'
                        }`}
                      >
                        {d.deleted_at ? 'eliminado' : d.status}
                      </span>
                    </td>
                    <td className="py-3 pr-3 font-bold text-sky-200">
                      {d.winner_num !== null && d.status !== 'stopped' ? d.winner_num : '—'}
                    </td>
                    <td className="py-3 pr-3 text-[11px] text-slate-300">
                      {d.started_by && <p>Inició: {d.started_by}</p>}
                      {d.stopped_by && <p className="text-amber-200">Paró: {d.stopped_by}</p>}
                      {d.closed_by && (
                        <p>
                          Cerró: {d.closed_by} ({d.close_reason})
                        </p>
                      )}
                      {d.deleted_by && (
                        <p className="text-rose-200">
                          Eliminó: {d.deleted_by}
                          {d.delete_reason ? ` — ${d.delete_reason}` : ''}
                        </p>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!d.deleted_at && d.status === 'draft' && !runningDraw && (
                          <button
                            type="button"
                            onClick={() => void handleStartDraft(d)}
                            className="rounded-lg border border-sky-400/40 bg-sky-500/20 px-2.5 py-1 font-semibold text-sky-100 hover:bg-sky-500/30"
                          >
                            Iniciar
                          </button>
                        )}
                        {!d.deleted_at && (d.status === 'completed' || d.status === 'stopped') && (
                          <button
                            type="button"
                            onClick={() => void handleCloseDraw(d)}
                            className="rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 font-semibold text-emerald-100 hover:bg-emerald-500/30"
                          >
                            Cerrar
                          </button>
                        )}
                        {!d.deleted_at && d.status !== 'running' && (
                          <button
                            type="button"
                            onClick={() => openDeleteModal(d)}
                            title="Eliminar lógicamente"
                            className="rounded-lg border border-rose-400/30 bg-rose-500/15 p-1.5 text-rose-200 hover:bg-rose-500/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {(payload?.draws.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No hay sorteos registrados para {selectedYear}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                Resumen legible de cada sorteo (la exportación JSON/CSV incluye el detalle completo).
              </p>
              <div className="inline-flex rounded-xl border border-white/10 bg-slate-950/70 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setAuditFilter('draws')}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    auditFilter === 'draws'
                      ? 'bg-sky-500/25 text-sky-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Solo sorteos
                </button>
                <button
                  type="button"
                  onClick={() => setAuditFilter('all')}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    auditFilter === 'all'
                      ? 'bg-sky-500/25 text-sky-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Todos los eventos
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-2 pr-3 font-semibold">Fecha</th>
                    <th className="py-2 pr-3 font-semibold">Acción</th>
                    <th className="py-2 pr-3 font-semibold">Configuración</th>
                    <th className="py-2 pr-3 font-semibold">Moderador</th>
                    <th className="py-2 text-right font-semibold">Ganador</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8">
                  {filteredAuditLogs.map((log) => {
                    const meta = AUDIT_EVENT_LABELS[log.event_type] ?? {
                      label: log.event_type,
                      cls: 'border-white/15 bg-slate-800/70 text-slate-200',
                    };
                    const details = (log.details ?? {}) as Record<string, unknown>;
                    const snapshot =
                      details.snapshot && typeof details.snapshot === 'object'
                        ? (details.snapshot as Record<string, unknown>)
                        : null;
                    const linkedDraw = log.draw_id ? drawsById.get(log.draw_id) : undefined;

                    const dTitle =
                      linkedDraw?.title ??
                      (typeof snapshot?.title === 'string'
                        ? snapshot.title
                        : typeof details.title === 'string'
                        ? details.title
                        : null);

                    const dMin =
                      linkedDraw?.min_num ??
                      (typeof snapshot?.min_num === 'number'
                        ? snapshot.min_num
                        : typeof details.minNum === 'number'
                        ? details.minNum
                        : null);

                    const dMax =
                      linkedDraw?.max_num ??
                      (typeof snapshot?.max_num === 'number'
                        ? snapshot.max_num
                        : typeof details.maxNum === 'number'
                        ? details.maxNum
                        : null);

                    const dPool =
                      linkedDraw?.pool_size ??
                      (typeof snapshot?.pool_size === 'number'
                        ? snapshot.pool_size
                        : typeof details.poolSize === 'number'
                        ? details.poolSize
                        : null);

                    const dSpin =
                      linkedDraw?.spin_mode ??
                      (typeof snapshot?.spin_mode === 'string'
                        ? snapshot.spin_mode
                        : typeof details.spinMode === 'string'
                        ? details.spinMode
                        : null);

                    const rawExcluded =
                      linkedDraw?.excluded_numbers ??
                      (Array.isArray(snapshot?.excluded_numbers)
                        ? snapshot.excluded_numbers
                        : Array.isArray(details.excludedNumbers)
                        ? details.excludedNumbers
                        : []);
                    const exclCount = Array.isArray(rawExcluded) ? rawExcluded.length : 0;

                    const rawWinner =
                      typeof details.winnerNum === 'number'
                        ? details.winnerNum
                        : typeof snapshot?.winner_num === 'number'
                        ? snapshot.winner_num
                        : linkedDraw?.winner_num ?? null;
                    const showWinner =
                      rawWinner !== null &&
                      log.event_type !== 'draw_stopped' &&
                      linkedDraw?.status !== 'stopped';

                    const reasonRaw =
                      typeof details.reason === 'string' && details.reason.trim().length > 0
                        ? details.reason.trim()
                        : null;
                    const reason =
                      reasonRaw === 'auto_complete'
                        ? 'Cierre automático al finalizar'
                        : reasonRaw === 'auto_timeout'
                        ? 'Tiempo de inactividad agotado'
                        : reasonRaw === 'manual'
                        ? 'Cierre manual'
                        : reasonRaw === 'stopped'
                        ? 'Sorteo cancelado'
                        : reasonRaw;

                    const configParts: string[] = [];
                    if (dMin !== null && dMax !== null) configParts.push(`Rango ${dMin}–${dMax}`);
                    if (dPool !== null) configParts.push(`${dPool} bolas`);
                    if (dSpin) configParts.push(dSpin === 'manual' ? 'Manual' : 'Automático');
                    if (exclCount > 0) configParts.push(`${exclCount} excl.`);

                    return (
                      <tr key={log.id} className="align-top">
                        <td className="whitespace-nowrap py-3 pr-3 text-[11px] text-slate-300">
                          {formatDateTimeEs(log.created_at)}
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}
                          >
                            {meta.label}
                          </span>
                          {reason && (
                            <p className="mt-1 text-[11px] text-slate-400">Motivo: {reason}</p>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-[11px] text-slate-200">
                          {dTitle && <p className="font-semibold text-white">{dTitle}</p>}
                          {configParts.length > 0 ? (
                            <p className="text-slate-300">{configParts.join(' · ')}</p>
                          ) : (
                            <p className="text-slate-500">—</p>
                          )}
                        </td>
                        <td className="py-3 pr-3 font-medium text-slate-200">
                          {log.actor_name || 'Sistema'}
                        </td>
                        <td className="py-3 text-right">
                          {showWinner ? (
                            <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full border-2 border-sky-400/75 bg-slate-50 px-2 text-xs font-extrabold text-slate-900">
                              {rawWinner}
                            </span>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredAuditLogs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-sm text-slate-400">
                        {auditFilter === 'draws'
                          ? `Sin eventos de sorteos registrados en ${selectedYear}.`
                          : `Sin eventos de auditoría en ${selectedYear}.`}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Two-step Stop / Soft-Delete Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-white/15 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle
                  className={`h-5 w-5 ${
                    modal.kind === 'stop' ? 'text-amber-400' : 'text-rose-400'
                  }`}
                />
                <h3 className="text-base font-bold text-white">
                  {modal.kind === 'stop'
                    ? 'Cancelar el sorteo en directo'
                    : 'Eliminar sorteo (borrado lógico)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {modal.step === 1 ? (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  {modal.kind === 'stop'
                    ? 'Este botón cancela el sorteo en curso (tuyo o de otro moderador), NO solo el giro del bombo. ¿Confirmas que deseas cancelarlo sin registrar ganador válido y liberar el bombo para todos?'
                    : '¿Confirmas que deseas archivar este sorteo? No se realiza DELETE físico: quedará marcado como eliminado y se guardará una copia completa en auditoría.'}
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => setModal({ ...modal, step: 2 })}
                    className={`rounded-xl px-4 py-2 text-xs font-bold text-white ${
                      modal.kind === 'stop'
                        ? 'bg-amber-600 hover:bg-amber-500'
                        : 'bg-rose-600 hover:bg-rose-500'
                    }`}
                  >
                    Sí, continuar
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">
                    Nombre obligatorio del moderador (2–60 caracteres)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    value={modalActorName}
                    onChange={(e) => setModalActorName(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">
                    Motivo (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={modalReason}
                    onChange={(e) => setModalReason(e.target.value)}
                    placeholder="Ej. Error en el rango de números"
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  />
                </div>

                {modalError && (
                  <p className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                    {modalError}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void submitModalAction()}
                    className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    {actionBusy
                      ? 'Procesando…'
                      : modal.kind === 'stop'
                      ? 'Sí, cancelar sorteo'
                      : 'Confirmar eliminación'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
