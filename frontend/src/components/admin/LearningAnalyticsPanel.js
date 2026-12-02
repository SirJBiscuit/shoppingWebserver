import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, BarChart3, RefreshCw, Trash2, Users } from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../../limbo/modals/ConfirmModal';

const fmtTime = (v) => (v ? new Date(v).toLocaleString() : '-');
const kindLabel = (k) => k.replace(/[._-]/g, ' ');

export default function LearningAnalyticsPanel() {
  const [settings, setSettings] = useState({ enabled: true, disabledKinds: [] });
  const [summary, setSummary] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState('');
  const [userId, setUserId] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { days, limit: 100 };
      if (kind) params.kind = kind;
      if (userId) params.userId = userId;
      const [s, sum, ev] = await Promise.all([
        api.get('/learning/admin/settings'),
        api.get('/learning/admin/summary', { params }),
        api.get('/learning/admin/events', { params }),
      ]);
      setSettings({ enabled: s.data.enabled !== false, disabledKinds: s.data.disabled_kinds || [] });
      setSummary(sum.data || []);
      setEvents(ev.data || []);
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
  const totals = useMemo(() => ({
    events: summary.reduce((n, r) => n + r.count, 0),
    users: new Set(summary.map((r) => r.userId)).size,
    beta: new Set(summary.filter((r) => r.isBetaTester).map((r) => r.userId)).size,
    kinds: new Set(summary.map((r) => r.kind)).size,
  }), [summary]);

  const saveSettings = async (patch) => {
    const next = { enabled: settings.enabled, disabledKinds: settings.disabledKinds, ...patch };
    setSettings(next);
    try {
      const r = await api.put('/learning/admin/settings', next);
      setSettings({ enabled: r.data.enabled !== false, disabledKinds: r.data.disabled_kinds || [] });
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
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 flex items-center"><Activity className="w-6 h-6 mr-2 text-primary-600" />Usage Learning</h2>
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
          <label className="flex items-center gap-2 font-medium text-gray-800 dark:text-gray-200">
            <input type="checkbox" checked={settings.enabled} onChange={(e) => saveSettings({ enabled: e.target.checked })} className="accent-primary-600" />
            Enable usage tracking
          </label>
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
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 font-semibold flex items-center"><Users className="w-4 h-4 mr-2 text-primary-600" />Recent events</div>
          <div className="max-h-96 overflow-y-auto scrollbar-3d">
            {events.map((e) => (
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
            {!events.length && <div className="p-8 text-center text-gray-400">No events match the filters.</div>}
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
