'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { rawApi } from './raw-api';
import type { AiStatus } from '../ai-text';
import { Activity, Cpu, Database, Globe, MemoryStick, Monitor, Network, Radio, Server, Users, Wifi, X } from 'lucide-react';

interface ThemeLike { surface: string; border: string; shadow: string; text: string; textMuted: string; accent: string; isDark: boolean }
interface Snapshot {
  publicUrl: string | null;
  tunnelEnabled: boolean;
  time: string;
  uptimeSeconds: number;
  cpu: { percent: number; cores: number; model: string };
  memory: { total: number; used: number; percent: number };
  network: { downloadBps: number; uploadBps: number; rxTotal: number; txTotal: number };
  gpu: { name: string; utilization: number | null; memoryUsed: number; memoryTotal: number } | null;
  services: { app: Svc; database: Svc; realtime: Svc };
  projects: number | null;
  platform: string;
  connections?: { accounts?: number; withPassword?: number; connectedDevices?: number; activeDevices?: number; activeUsers?: number; sessions?: number; websockets: number | null; websocketPeople: number | null; openRooms: number | null };
}
interface Svc { ok: boolean; latencyMs: number | null }

const GB = 1024 ** 3;
const bytes = (n: number) => (n >= GB ? `${(n / GB).toFixed(1)} ГБ` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(0)} МБ` : `${Math.round(n / 1024)} КБ`);
const speed = (n: number) => (n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(2)} МБ/с` : `${Math.round(n / 1024)} КБ/с`);
const uptime = (s: number) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} д ${h} ч` : h ? `${h} ч ${m} мин` : `${m} мин`;
};

function browserGpu(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return 'WebGL недоступен';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'Видеокарта скрыта браузером';
  } catch {
    return 'Не удалось определить';
  }
}

function Meter({ value, color, label }: { value: number; color: string; label?: string }) {
  return <div role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(148,163,184,.18)' }}>
    <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(2, Math.min(100, value))}%`, background: color }} />
  </div>;
}

function Row({ icon, title, value, children, theme }: { icon: ReactNode; title: string; value: string; children?: ReactNode; theme: ThemeLike }) {
  return <div className="space-y-1.5 rounded-xl border p-2.5" style={{ borderColor: theme.border }}>
    <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 font-semibold" style={{ color: theme.text }}>{icon}{title}</span><span className="font-mono tabular-nums" style={{ color: theme.accent }}>{value}</span></div>
    {children}
  </div>;
}

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} ГБ`;

export function ServerStatus({ theme }: { theme: ThemeLike }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [ping, setPing] = useState<number | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [gpu] = useState(() => (typeof window === 'undefined' ? '' : browserGpu()));
  const history = useRef<number[]>([]);
  const root = useRef<HTMLDivElement>(null);
  // 8.09 П7: видеопамять, которую занимает модель ИИ. Нет данных или модель не загружена — строки нет.
  const [vram, setVram] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const poll = () => rawApi<AiStatus>('ai/status').then((st) => { if (alive) setVram(typeof st.vramUsed === 'number' && st.vramUsed > 0 ? st.vramUsed : null); }, () => { if (alive) setVram(null); });
    poll();
    const timer = setInterval(poll, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    // Индикатор — только про /system. Один сбой опроса (туннель, перезапуск прокси) не считается потерей связи:
    // «Нет связи» показываем после двух ошибок подряд.
    let failures = 0;
    const poll = async () => {
      const started = performance.now();
      try {
        const reply = await fetch('/api/board/system', { cache: 'no-store' });
        if (!reply.ok) throw new Error(String(reply.status));
        const data = (await reply.json()) as Snapshot;
        if (!alive) return;
        failures = 0;
        setPing(Math.round(performance.now() - started));
        setSnap(data); setOnline(true);
        history.current = [...history.current.slice(-29), data.cpu.percent];
      } catch {
        failures += 1;
        if (alive && failures >= 2) setOnline(false);
      } finally {
        if (alive) timer = setTimeout(poll, document.hidden ? 8000 : 2500);
      }
    };
    void poll();
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as globalThis.Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const color = online === false ? '#f43f5e' : online ? '#34d399' : '#94a3b8';
  const style: CSSProperties = { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text, boxShadow: theme.shadow };
  const pingColor = ping === null ? theme.textMuted : ping < 80 ? '#34d399' : ping < 250 ? '#fbbf24' : '#f43f5e';
  const svc = (s?: Svc) => s ? (s.ok ? `работает${s.latencyMs !== null ? ` · ${s.latencyMs} мс` : ''}` : 'недоступен') : '—';

  return <div ref={root} className="relative flex items-center" onPointerDown={(e) => e.stopPropagation()}>
    <button type="button" onClick={() => setOpen((o) => !o)} aria-label={`Сервер: ${online === false ? 'нет связи' : online ? 'подключён' : 'проверка'}`}
      title="Состояние сервера ТЕНТАКЛИ" className="flex h-7 items-center gap-1.5 rounded-full border px-2 text-[11px] font-semibold transition-colors hover:bg-sky-500/15" style={style}>
      <span className="relative flex h-2 w-2">
        {online && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: color }} />}
        <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: color }} />
      </span>
      <Server size={12} style={{ color: theme.accent }} className="hidden sm:block" />
      <span className="hidden sm:inline">{online === false ? 'Нет связи' : online ? 'Сервер' : '…'}</span>
      {snap && <>
        <span className="hidden font-mono tabular-nums md:inline" style={{ color: pingColor }}>{ping} мс</span>
        <span className="hidden font-mono tabular-nums 2xl:inline" style={{ color: theme.textMuted }}>CPU {snap.cpu.percent}%</span>
        <span className="hidden font-mono tabular-nums 2xl:inline" style={{ color: theme.textMuted }}>ОЗУ {snap.memory.percent}%</span>
      </>}
    </button>
    {open && <div className="animate-pop-in absolute right-0 top-9 z-50 w-[300px] rounded-2xl border p-3 text-[11px]" style={{ ...style, backgroundColor: theme.isDark ? '#141c2b' : '#ffffff' }}>
      <div className="mb-2 flex items-center justify-between">
        <strong className="flex items-center gap-1.5 text-[12px]"><Activity size={14} style={{ color }} />Состояние сервера ТЕНТАКЛИ</strong>
        <button className="rounded p-1 hover:bg-white/10" aria-label="Закрыть" onClick={() => setOpen(false)}><X size={13} /></button>
      </div>
      {online === false && <p className="rounded-lg bg-rose-500/15 p-2 text-rose-300">Сервер не отвечает. Проверьте, что Docker Desktop запущен и start.bat выполнен.</p>}
      {snap && <div className="space-y-2" style={{ color: theme.text }}>
        <Row theme={theme} icon={<Wifi size={13} />} title="Связь" value={`${ping} мс`}>
          <div className="flex justify-between text-[10px]" style={{ color: theme.textMuted }}><span>↓ загрузка {speed(snap.network.downloadBps)}</span><span>↑ отдача {speed(snap.network.uploadBps)}</span></div>
          <div className="flex justify-between text-[10px]" style={{ color: theme.textMuted }}><span>Всего принято {bytes(snap.network.rxTotal)}</span><span>отправлено {bytes(snap.network.txTotal)}</span></div>
        </Row>
        <Row theme={theme} icon={<Cpu size={13} />} title="Процессор" value={`${snap.cpu.percent}%`}>
          <Meter value={snap.cpu.percent} color="#a78bfa" label="Загрузка CPU" />
          <div className="truncate text-[10px]" style={{ color: theme.textMuted }}>{snap.cpu.model} · {snap.cpu.cores} яд.</div>
        </Row>
        <Row theme={theme} icon={<MemoryStick size={13} />} title="Оперативная память" value={`${snap.memory.percent}%`}>
          <Meter value={snap.memory.percent} color="#22d3ee" label="Загрузка ОЗУ" />
          <div className="text-[10px]" style={{ color: theme.textMuted }}>{bytes(snap.memory.used)} из {bytes(snap.memory.total)}</div>
        </Row>
        <Row theme={theme} icon={<Monitor size={13} />} title="Видеокарта (GPU)" value={snap.gpu ? `${snap.gpu.utilization ?? '—'}%` : vram !== null ? `ИИ ${gb(vram)}` : 'не подключена'}>
          {snap.gpu ? <>
            <Meter value={snap.gpu.utilization ?? 0} color="#f472b6" label="Загрузка GPU" />
            <div className="text-[10px]" style={{ color: theme.textMuted }}>{snap.gpu.name} · память {bytes(snap.gpu.memoryUsed)} / {bytes(snap.gpu.memoryTotal)}</div>
            {vram !== null && <div data-testid="server-vram" className="font-mono text-[10px]" style={{ color: theme.textMuted }}>VRAM: {gb(vram)} · модель ИИ</div>}
          </> : <div className="space-y-1 text-[10px] leading-snug" style={{ color: theme.textMuted }}>
            {vram !== null && <div data-testid="server-vram" className="font-mono">VRAM: {gb(vram)} · модель ИИ</div>}
            <div>Загрузку GPU видно серверу при включённом доступе NVIDIA в Docker. Браузер: {gpu}</div>
          </div>}
        </Row>
        <Row theme={theme} icon={<Radio size={13} />} title="Службы" value="">
          <div className="space-y-0.5 text-[10px]" style={{ color: theme.textMuted }}>
            <div className="flex justify-between"><span className="flex items-center gap-1"><Server size={10} />Приложение</span><span>{svc(snap.services.app)}</span></div>
            <div className="flex justify-between"><span className="flex items-center gap-1"><Database size={10} />База данных</span><span>{svc(snap.services.database)}</span></div>
            <div className="flex justify-between"><span className="flex items-center gap-1"><Network size={10} />Совместная работа</span><span>{svc(snap.services.realtime)}</span></div>
            <div className="flex justify-between"><span className="flex items-center gap-1"><Globe size={10} />Внешний туннель</span><span>{snap.publicUrl ? 'активен' : snap.tunnelEnabled ? 'запуск…' : 'локальный режим'}</span></div>
          </div>
        </Row>
        {snap.connections && <Row theme={theme} icon={<Users size={13} />} title="Подключения" value={`${snap.connections.activeUsers ?? 0} онлайн`}>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px]" style={{ color: theme.textMuted }} data-testid="server-connections">
            <span>Активны сейчас (2 мин)</span><b className="text-right" style={{ color: theme.text }}>{snap.connections.activeDevices ?? 0} устр. · {snap.connections.activeUsers ?? 0} чел.</b>
            <span>Подключено за 15 мин</span><b className="text-right" style={{ color: theme.text }}>{snap.connections.connectedDevices ?? 0} устр.</b>
            <span>Живых соединений (WebSocket)</span><b className="text-right" style={{ color: theme.text }}>{snap.connections.websockets ?? '—'}</b>
            <span>Открытых карт с людьми</span><b className="text-right" style={{ color: theme.text }}>{snap.connections.openRooms ?? '—'}</b>
            <span>Всего входов (сессий)</span><b className="text-right" style={{ color: theme.text }}>{snap.connections.sessions ?? 0}</b>
            <span>Аккаунтов (с паролем)</span><b className="text-right" style={{ color: theme.text }}>{snap.connections.accounts ?? 0} ({snap.connections.withPassword ?? 0})</b>
          </div>
        </Row>}
        <div className="flex justify-between text-[10px]" style={{ color: theme.textMuted }}>
          <span>Аптайм {uptime(snap.uptimeSeconds)}</span><span>Карт на сервере: {snap.projects ?? '—'}</span>
        </div>
        <div className="truncate text-[9px]" style={{ color: theme.textMuted }}>{snap.platform}</div>
      </div>}
      {!snap && online !== false && <p style={{ color: theme.textMuted }}>Проверяем сервер…</p>}
    </div>}
  </div>;
}
