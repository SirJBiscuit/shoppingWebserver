import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, BarChart3, Download, RefreshCw, Search, Trash2, Users } from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../../limbo/modals/ConfirmModal';

const fmtTime = (v) => (v ? new Date(v).toLocaleString() : '-');
const kindLabel = (k) => k.replace(/[._-]/g, ' ');

export default function LearningAnalyticsPanel({ compact = false }) {
  const [settings, setSettings] = useState({ enabled: true, disabledKinds: [] });
  const [summary, setSummary] = useState([]);
  const [events, setEvents] = useState([]);
  const [funnel, setFunnel] = useState([]);
  const [widgetStats, setWidgetStats] = useState([]);
  const [errorStats, setErrorStats] = useState([]);
  const [loading, setLoading] = useState(false);
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState('');
  const [userId, setUserId] = useState('');
  const [search, setSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { days, limit: 100 };
      if (kind) params.kind = kind;
      if (userId) params.userId = userId;
      const [s, sum, ev, fn, ws, er] = await Promise.all([
        api.get('/learning/admin/settings'),
        api.get('/learning/admin/summary', { params }),
        api.get('/learning/admin/events', { params }),
        api.get('/learning/admin/funnel', { params }),
        api.get('/learning/admin/widgets', { params }),
        api.get('/learning/admin/errors', { params }),
      ]);
      setSettings({
        enabled: s.data.enabled !== false,
        disabledKinds: s.data.disabled_kinds || [],
        retentionDays: s.data.retention_days || 90,
        collectPayloads: s.data.collect_payloads !== false,
      });
      setSummary(sum.data || []);
      setEvents(ev.data || []);
      setFunnel(fn.data || []);
      setWidgetStats(ws.data || []);
      setErrorStats(er.data || []);
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to load learning analytics');
    } finally {
      setLoading(false);
    }
  }, [days, kind, userId]);

  useEffect(() => { load(); }, [load]);

  const users = useMemo(() => {
    const map = new Map();
    [...summary, ...events].forEach((r) => {
      map.set(r.userId || r.user_id, {
        id: r.userId || r.user_id,
        username: r.username,
        beta: r.isBetaTester ?? r.is_beta_tester,
        admin: r.isAdmin ?? r.is_admin,
      });
    });
    return [...map.values()].sort((a, b) => a.username.localeCompare(b.username));
  }, [summary, events]);

  const kinds = useMemo(() => [...new Set(summary.map((r) => r.kind).concat(events.map((r) => r.kind)))].sort(), [summary, events]);
  const selectedUser = useMemo(() => users.find((u) => String(u.id) === String(userId)) || null, [users, userId]);
  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return events;
    return events.filter((e) => [e.username, e.kind, e.data?.path, e.data?.target, e.data?.widgetId, e.data?.url, JSON.stringify(e.data || {})]
      .filter(Boolean).join(' ').toLowerCase().includes(q));
  }, [events, search]);
  const totals = useMemo(() => ({
    events: summary.reduce((n, r) => n + r.count, 0),
    users: new Set(summary.map((r) => r.userId)).size,
    beta: new Set(summary.filter((r) => r.isBetaTester).map((r) => r.userId)).size,
    kinds: new Set(summary.map((r) => r.kind)).size,
  }), [summary]);

  const saveSettings = async (patch) => {
    const next = {
      enabled: settings.enabled,
      disabledKinds: settings.disabledKinds,
      retentionDays: settings.retentionDays || 90,
      collectPayloads: settings.collectPayloads !== false,
      ...patch,
    };
    setSettings(next);
    try {
      const r = await api.put('/learning/admin/settings', next);
      setSettings({
        enabled: r.data.enabled !== false,
        disabledKinds: r.data.disabled_kinds || [],
        retentionDays: r.data.retention_days || 90,
        collectPayloads: r.data.collect_payloads !== false,
      });
    } catch {
      setError('Failed to save tracking settings');
      load();
    }
  };

  const toggleKind = (k) => {
    const disabled = new Set(settings.disabledKinds || []);
    if (disabled.has(k)) disabled.delete(k); else disabled.add(k);
    saveSettings({ disabledKinds: [...disabled] });
  };

  const exportEvents = () => {
    const rows = filteredEvents.map((e) => ({
      id: e.id,
      user: e.username,
      kind: e.kind,
      data: e.data || {},
      timezone: e.client_tz || '',
      createdAt: e.created_at,
    }));
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), filters: { days, kind, userId, search }, events: rows }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `learning-events-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const clearFiltered = async () => {
    setConfirmClear(false);
    try {
      await api.delete('/learning/admin/events', { params: { ...(kind ? { kind } : {}), ...(userId ? { userId } : {}) } });
      load();
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to delete learning data');
    }
  };

  const badge = (u) => (
    <>
      {u.admin && <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 text-[10px] font-bold">ADMIN</span>}
      {u.beta && <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 text-[10px] font-bold">BETA</span>}
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {!compact && (
            <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 flex items-center"><Activity className="w-6 h-6 mr-2 text-primary-600" />Usage Learning</h2>
          )}
          <p className="text-sm text-gray-500 dark:text-gray-400">Track how users and beta testers interact with pages, widgets and features.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={load} disabled={loading} className="btn-secondary flex items-center">
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />Refresh
          </button>
          <button type="button" disabled={!kind && !userId} onClick={() => setConfirmClear(true)} className="px-4 py-2 rounded-lg bg-red-600 text-white disabled:opacity-40 flex items-center">
            <Trash2 className="w-4 h-4 mr-2" />Clear filtered
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">{error}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[['Events', totals.events], ['Users', totals.users], ['Beta testers', totals.beta], ['Event kinds', totals.kinds]].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4">
            <div className="text-xs text-gray-500 dark:text-gray-400">{label}</div>
            <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">{value}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 font-medium text-gray-800 dark:text-gray-200">
              <input type="checkbox" checked={settings.enabled} onChange={(e) => saveSettings({ enabled: e.target.checked })} className="accent-primary-600" />
              Enable usage tracking
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              <input type="checkbox" checked={settings.collectPayloads !== false} onChange={(e) => saveSettings({ collectPayloads: e.target.checked })} className="accent-primary-600" />
              Store event details
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              Retention
              <select value={settings.retentionDays || 90} onChange={(e) => saveSettings({ retentionDays: Number(e.target.value) })} className="px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700">
                {[7, 30, 90, 180, 365].map((d) => <option key={d} value={d}>{d}d</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700">
              {[1, 7, 30, 90].map((d) => <option key={d} value={d}>Last {d} day{d > 1 ? 's' : ''}</option>)}
            </select>
            <select value={userId} onChange={(e) => setUserId(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700">
              <option value="">All users</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.username}{u.beta ? ' (beta)' : u.admin ? ' (admin)' : ''}</option>)}
            </select>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700">
              <option value="">All event kinds</option>
              {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <label className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search events…"
                className="pl-8 pr-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 w-44" />
            </label>
            <button type="button" onClick={exportEvents} disabled={!filteredEvents.length} title="Download filtered events as JSON"
              className="px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 disabled:opacity-40 flex items-center">
              <Download className="w-3.5 h-3.5 mr-1.5" />Export
            </button>
          </div>
        </div>
        {kinds.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {kinds.map((k) => {
              const disabled = (settings.disabledKinds || []).includes(k);
              return (
                <button type="button" key={k} onClick={() => toggleKind(k)} title={disabled ? 'Enable tracking for this kind' : 'Disable tracking for this kind'}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${disabled ? 'bg-gray-100 text-gray-400 border-gray-200 dark:bg-gray-700 dark:border-gray-600' : 'bg-primary-50 text-primary-700 border-primary-200 dark:bg-primary-900/20 dark:text-primary-300 dark:border-primary-800'}`}>
                  {k}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
          <div className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Shopping funnel</div>
          <div className="space-y-2">
            {funnel.map((s) => {
              const width = Math.max(4, Math.min(100, s.conversion || 0));
              return (
                <div key={s.id}>
                  <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400">
                    <span>{s.label}</span><span>{s.users} users · {s.events} events · {s.conversion}%</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                    <div className="h-full rounded-full bg-primary-500" style={{ width: `${width}%` }} />
                  </div>
                </div>
              );
            })}
            {!funnel.length && <div className="text-sm text-gray-400">No funnel data yet.</div>}
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
          <div className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Widget usage</div>
          <div className="space-y-2 max-h-64 overflow-y-auto scrollbar-3d">
            {widgetStats.slice(0, 8).map((w) => (
              <div key={`${w.widgetId}-${w.action}`} className="flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-gray-800 dark:text-gray-200 truncate">{w.widgetId}</div>
                  <div className="text-xs text-gray-400 truncate">{w.action} · {w.userNames?.join(', ')}</div>
                </div>
                <div className="font-bold text-primary-600">{w.count}</div>
              </div>
            ))}
            {!widgetStats.length && <div className="text-sm text-gray-400">No widget events yet.</div>}
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
          <div className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Error correlation</div>
          <div className="space-y-2 max-h-64 overflow-y-auto scrollbar-3d">
            {errorStats.slice(0, 6).map((e) => (
              <div key={e.id} className="rounded-lg bg-red-50 dark:bg-red-900/10 border border-red-100 dark:border-red-900/30 p-2 text-xs">
                <div className="font-medium text-red-700 dark:text-red-300">{e.username} · {e.data?.status || ''} {e.data?.url}</div>
                <div className="text-gray-500 dark:text-gray-400 mt-1">after {e.previous_kind || 'unknown'} {e.previous_data?.path || e.previous_data?.target || e.previous_data?.widgetId || ''}</div>
                <div className="text-gray-400 mt-0.5">{fmtTime(e.created_at)}</div>
              </div>
            ))}
            {!errorStats.length && <div className="text-sm text-gray-400">No API errors recorded.</div>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 font-semibold flex items-center"><BarChart3 className="w-4 h-4 mr-2 text-primary-600" />Top user events</div>
          <div className="max-h-96 overflow-y-auto scrollbar-3d">
            {summary.map((r) => (
              <div key={`${r.userId}-${r.kind}`} className="flex items-center gap-3 px-4 py-2.5 border-b border-gray-100 dark:border-gray-700/60 text-sm">
                <div className="w-32 min-w-0">
                  <div className="font-medium truncate text-gray-800 dark:text-gray-200">{r.username}</div>
                  <div className="flex gap-1">{badge(r)}</div>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate text-gray-700 dark:text-gray-300">{kindLabel(r.kind)}</div>
                  <div className="text-xs text-gray-400">last {fmtTime(r.lastSeen)}</div>
                </div>
                <div className="text-lg font-bold text-primary-600">{r.count}</div>
              </div>
            ))}
            {!summary.length && <div className="p-8 text-center text-gray-400">No learning data yet.</div>}
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 font-semibold flex items-center"><Users className="w-4 h-4 mr-2 text-primary-600" />{selectedUser ? `Timeline — ${selectedUser.username}` : 'Recent events'}</div>
          <div className="max-h-96 overflow-y-auto scrollbar-3d">
            {filteredEvents.map((e) => (
              <div key={e.id} className="px-4 py-2.5 border-b border-gray-100 dark:border-gray-700/60 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-medium text-gray-800 dark:text-gray-200">{e.username}</span>
                    <span className="ml-2 text-primary-600 font-semibold">{e.kind}</span>
                  </div>
                  <span className="text-xs text-gray-400 shrink-0">{fmtTime(e.created_at)}</span>
                </div>
                {e.data && Object.keys(e.data).length > 0 && (
                  <pre className="mt-1 max-h-20 overflow-auto text-[11px] text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-900/50 rounded p-2">{JSON.stringify(e.data, null, 2)}</pre>
                )}
              </div>
            ))}
            {!filteredEvents.length && <div className="p-8 text-center text-gray-400">No events match the filters.</div>}
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmClear}
        title="Clear learning data?"
        message={`Delete events${kind ? ` for kind "${kind}"` : ''}${userId ? ' for the selected user' : ''}? This cannot be undone.`}
        confirmText="Delete"
        type="danger"
        onConfirm={clearFiltered}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
