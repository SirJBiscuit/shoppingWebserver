import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, BarChart3, Download, RefreshCw, Search, Trash2, Users } from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../../limbo/modals/ConfirmModal';

const fmtTime = (v) => (v ? new Date(v).toLocaleString() : '-');
const kindLabel = (k) => k.replace(/[._-]/g, ' ');
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const fmtMinutes = (m) => {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${ap}`;
};

// 7×24 activity heatmap — darker sky = more events in that user's tz hour.
const HeatmapGrid = ({ data }) => {
  if (!data) return <div className="text-sm text-gray-400 py-4">Loading heatmap…</div>;
  const peak = Math.max(data.peak || 1, 1);
  return (
    <div className="overflow-x-auto">
      <div className="inline-grid gap-[3px]" style={{ gridTemplateColumns: '2.2rem repeat(24, minmax(0.9rem, 1fr))' }}>
        <div />
        {Array.from({ length: 24 }, (_, h) => (
          <div key={h} className="text-[9px] text-gray-400 text-center">{h}</div>
        ))}
        {DAY_NAMES.map((d, di) => (
          <Fragment key={d}>
            <div className="text-[10px] text-gray-500 dark:text-gray-400 pr-1 text-right self-center">{d}</div>
            {Array.from({ length: 24 }, (_, h) => {
              const c = data.grid?.[di]?.[h] || 0;
              const a = c ? Math.max(0.12, c / peak) : 0.03;
              return (
                <div
                  key={`${d}-${h}`}
                  title={`${d} ${h}:00 — ${c} event${c === 1 ? '' : 's'}`}
                  className="h-3.5 rounded-[3px]"
                  style={{ background: `rgba(14, 165, 233, ${a})`, outline: '1px solid rgba(100,116,139,0.15)' }}
                />
              );
            })}
          </Fragment>
        ))}
      </div>
      <div className="mt-2 text-[11px] text-gray-400">{data.events} events · peak {data.peak}/slot</div>
    </div>
  );
};

export default function LearningAnalyticsPanel({ compact = false, view = 'analytics' }) {
  const [settings, setSettings] = useState({ enabled: true, disabledKinds: [] });
  const [summary, setSummary] = useState([]);
  const [events, setEvents] = useState([]);
  const [funnel, setFunnel] = useState([]);
  const [widgetStats, setWidgetStats] = useState([]);
  const [errorStats, setErrorStats] = useState([]);
  const [heatmap, setHeatmap] = useState(null);
  const [audit, setAudit] = useState([]);
  const [myPrefs, setMyPrefs] = useState({ optedOut: false });
  const [userInsights, setUserInsights] = useState(null);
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
        sampleRate: s.data.sample_rate || 100,
        trackAdmins: s.data.track_admins !== false,
        trackBeta: s.data.track_beta !== false,
        trackUsers: s.data.track_users !== false,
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

  // View-specific data — heatmap for analytics/cohort, audit+prefs for
  // controls, per-user learned profile for the users view.
  useEffect(() => {
    if (view === 'analytics') {
      api.get('/learning/admin/heatmap', { params: { days, group: 'all', ...(userId ? { userId } : {}) } })
        .then((r) => setHeatmap(r.data)).catch(() => setHeatmap(null));
    } else if (view === 'cohort') {
      api.get('/learning/admin/heatmap', { params: { days, group: 'beta' } })
        .then((r) => setHeatmap(r.data)).catch(() => setHeatmap(null));
    } else if (view === 'controls') {
      api.get('/learning/admin/audit').then((r) => setAudit(r.data || [])).catch(() => {});
      api.get('/learning/preferences').then((r) => setMyPrefs({ optedOut: r.data.optedOut })).catch(() => {});
    }
  }, [view, days, userId]);

  useEffect(() => {
    if (view === 'users' && userId) {
      api.get(`/learning/admin/insights/${userId}`, { params: { days } })
        .then((r) => setUserInsights(r.data)).catch(() => setUserInsights(null));
    } else {
      setUserInsights(null);
    }
  }, [view, userId, days]);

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

  // Per-user rollup for the Users view.
  const userRollup = useMemo(() => {
    const map = new Map();
    summary.forEach((r) => {
      const cur = map.get(r.userId) || { userId: r.userId, username: r.username, beta: r.isBetaTester, admin: r.isAdmin, events: 0, kinds: new Set(), lastSeen: r.lastSeen };
      cur.events += r.count;
      cur.kinds.add(r.kind);
      if (r.lastSeen > cur.lastSeen) cur.lastSeen = r.lastSeen;
      map.set(r.userId, cur);
    });
    return [...map.values()].sort((a, b) => b.events - a.events);
  }, [summary]);

  // Combined beta-tester cohort.
  const cohort = useMemo(() => {
    const rows = summary.filter((r) => r.isBetaTester);
    const kindAgg = {};
    const hours = {};
    rows.forEach((r) => {
      kindAgg[r.kind] = (kindAgg[r.kind] || 0) + r.count;
      Object.entries(r.hours || {}).forEach(([h, c]) => { hours[h] = (hours[h] || 0) + c; });
    });
    return {
      testers: new Set(rows.map((r) => r.userId)).size,
      events: rows.reduce((n, r) => n + r.count, 0),
      kinds: Object.entries(kindAgg).map(([k, c]) => ({ kind: k, count: c })).sort((a, b) => b.count - a.count),
      hours,
      rows: userRollup.filter((u) => u.beta),
    };
  }, [summary, userRollup]);

  // Event kinds grouped by prefix for per-feature toggles.
  const kindGroups = useMemo(() => {
    const g = {};
    kinds.forEach((k) => {
      const prefix = k.split('.')[0] || k;
      const group = g[prefix] || [];
      group.push(k);
      g[prefix] = group;
    });
    return g;
  }, [kinds]);

  const toggleKindGroup = (prefix) => {
    const group = kindGroups[prefix] || [];
    const disabled = new Set(settings.disabledKinds || []);
    const allOff = group.every((k) => disabled.has(k));
    group.forEach((k) => { if (allOff) disabled.delete(k); else disabled.add(k); });
    saveSettings({ disabledKinds: [...disabled] });
  };

  const saveMyPrefs = async (optedOut) => {
    setMyPrefs({ optedOut });
    try {
      await api.put('/learning/preferences', { optedOut });
    } catch {
      setError('Failed to save tracking preference');
      setMyPrefs({ optedOut: !optedOut });
    }
  };

  const saveSettings = async (patch) => {
    const next = {
      enabled: settings.enabled,
      disabledKinds: settings.disabledKinds,
      retentionDays: settings.retentionDays || 90,
      collectPayloads: settings.collectPayloads !== false,
      sampleRate: settings.sampleRate || 100,
      trackAdmins: settings.trackAdmins !== false,
      trackBeta: settings.trackBeta !== false,
      trackUsers: settings.trackUsers !== false,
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
        sampleRate: r.data.sample_rate || 100,
        trackAdmins: r.data.track_admins !== false,
        trackBeta: r.data.track_beta !== false,
        trackUsers: r.data.track_users !== false,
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

      {view === 'analytics' && (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[['Events', totals.events], ['Users', totals.users], ['Beta testers', totals.beta], ['Event kinds', totals.kinds]].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4">
            <div className="text-xs text-gray-500 dark:text-gray-400">{label}</div>
            <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">{value}</div>
          </div>
        ))}
      </div>
      )}

      {view !== 'controls' && (
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-400">Filters</span>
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
      </div>
      )}

      {view === 'controls' && (<>
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-4">
          <div className="font-semibold text-gray-900 dark:text-gray-100">Tracking controls</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
            <label className="flex items-center gap-2 font-medium text-gray-800 dark:text-gray-200">
              <input type="checkbox" checked={settings.enabled} onChange={(e) => saveSettings({ enabled: e.target.checked })} />
              Enable usage tracking
            </label>
            <label className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              <input type="checkbox" checked={settings.collectPayloads !== false} onChange={(e) => saveSettings({ collectPayloads: e.target.checked })} />
              Store event details
            </label>
            <label className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              <input type="checkbox" checked={!myPrefs.optedOut} onChange={(e) => saveMyPrefs(!e.target.checked)} />
              Track my own activity
            </label>
            <label className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              <input type="checkbox" checked={settings.trackAdmins !== false} onChange={(e) => saveSettings({ trackAdmins: e.target.checked })} />
              Track admins
            </label>
            <label className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              <input type="checkbox" checked={settings.trackBeta !== false} onChange={(e) => saveSettings({ trackBeta: e.target.checked })} />
              Track beta testers
            </label>
            <label className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              <input type="checkbox" checked={settings.trackUsers !== false} onChange={(e) => saveSettings({ trackUsers: e.target.checked })} />
              Track regular users
            </label>
            <label className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              Retention
              <select value={settings.retentionDays || 90} onChange={(e) => saveSettings({ retentionDays: Number(e.target.value) })} className="px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700">
                {[7, 30, 90, 180, 365].map((d) => <option key={d} value={d}>{d}d</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              Sampling
              <select value={settings.sampleRate || 100} onChange={(e) => saveSettings({ sampleRate: Number(e.target.value) })} className="px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700" title="Deterministic per-user sampling — the same users are always in or out">
                {[100, 50, 25, 10].map((p) => <option key={p} value={p}>{p}% of users</option>)}
              </select>
            </label>
          </div>

          {Object.keys(kindGroups).length > 0 && (
            <div className="pt-3 border-t border-gray-200 dark:border-gray-700 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-gray-400">Per-feature tracking</div>
              {Object.entries(kindGroups).map(([prefix, group]) => {
                const disabled = new Set(settings.disabledKinds || []);
                const allOff = group.every((k) => disabled.has(k));
                const someOff = group.some((k) => disabled.has(k));
                return (
                  <div key={prefix} className="space-y-1.5">
                    <button type="button" onClick={() => toggleKindGroup(prefix)}
                      className={`text-xs font-bold px-2 py-0.5 rounded-md border ${allOff ? 'bg-gray-100 text-gray-400 border-gray-200 dark:bg-gray-700 dark:border-gray-600' : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/20 dark:text-indigo-300 dark:border-indigo-800'}`}
                      title={`Toggle all ${group.length} "${prefix}.*" event kinds`}>
                      {prefix}.* {someOff && !allOff ? '· partial' : ''}
                    </button>
                    <div className="flex flex-wrap gap-1.5">
                      {group.map((k) => (
                        <button type="button" key={k} onClick={() => toggleKind(k)} title={disabled.has(k) ? 'Enable tracking' : 'Disable tracking'}
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${disabled.has(k) ? 'bg-gray-100 text-gray-400 border-gray-200 dark:bg-gray-700 dark:border-gray-600' : 'bg-primary-50 text-primary-700 border-primary-200 dark:bg-primary-900/20 dark:text-primary-300 dark:border-primary-800'}`}>
                          {k}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 font-semibold">Admin audit log</div>
          <div className="max-h-64 overflow-y-auto scrollbar-3d">
            {audit.map((a) => (
              <div key={a.id} className="px-4 py-2 border-b border-gray-100 dark:border-gray-700/60 text-sm flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-medium text-gray-800 dark:text-gray-200">{a.username || 'system'}</span>
                  <span className="ml-2 text-primary-600 font-semibold">{a.action}</span>
                  <span className="ml-2 text-xs text-gray-400 truncate">{JSON.stringify(a.detail)}</span>
                </div>
                <span className="text-xs text-gray-400 shrink-0">{fmtTime(a.created_at)}</span>
              </div>
            ))}
            {!audit.length && <div className="p-6 text-center text-sm text-gray-400">No admin actions recorded yet.</div>}
          </div>
        </div>
      </>)}

      {view === 'users' && (<>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {userRollup.map((u) => (
            <button type="button" key={u.userId} onClick={() => setUserId(String(u.userId))}
              className={`text-left rounded-xl border p-3 transition ${String(u.userId) === String(userId) ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20' : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-primary-300'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="font-medium text-gray-800 dark:text-gray-200 truncate">{u.username}</div>
                <div className="flex gap-1">{badge(u)}</div>
              </div>
              <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{u.events} events · {u.kinds.size} kinds · last {fmtTime(u.lastSeen)}</div>
            </button>
          ))}
          {!userRollup.length && <div className="col-span-full p-8 text-center text-sm text-gray-400">No users have learning data yet.</div>}
        </div>

        {userInsights && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
            <div className="font-semibold text-gray-900 dark:text-gray-100 mb-2">Learned profile — {selectedUser?.username}</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div><div className="text-xs text-gray-400">Events</div><div className="font-bold">{userInsights.events}</div></div>
              <div><div className="text-xs text-gray-400">Learned active window</div><div className="font-bold">{userInsights.activeWindow ? `${fmtMinutes(userInsights.activeWindow.from)} – ${fmtMinutes(userInsights.activeWindow.to)}` : '—'}</div></div>
              <div><div className="text-xs text-gray-400">First seen</div><div className="font-bold">{fmtTime(userInsights.firstSeen)}</div></div>
              <div><div className="text-xs text-gray-400">Top kinds</div><div className="font-bold truncate">{(userInsights.topKinds || []).slice(0, 3).map((k) => k.kind).join(', ') || '—'}</div></div>
            </div>
          </div>
        )}
      </>)}

      {view === 'cohort' && (<>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[['Beta testers', cohort.testers], ['Cohort events', cohort.events], ['Event kinds', cohort.kinds.length], ['Tracked', settings.trackBeta !== false ? 'on' : 'off']].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4">
              <div className="text-xs text-gray-500 dark:text-gray-400">{label}</div>
              <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">{value}</div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
            <div className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Combined beta activity</div>
            <HeatmapGrid data={heatmap} />
          </div>
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 font-semibold">Per-tester breakdown</div>
            <div className="max-h-80 overflow-y-auto scrollbar-3d">
              {cohort.rows.map((u) => (
                <button type="button" key={u.userId} onClick={() => setUserId(String(u.userId))}
                  className="w-full flex items-center gap-3 px-4 py-2.5 border-b border-gray-100 dark:border-gray-700/60 text-sm text-left hover:bg-gray-50 dark:hover:bg-gray-700/40">
                  <span className="font-medium text-gray-800 dark:text-gray-200">{u.username}</span>
                  <span className="text-xs text-gray-400 flex-1 truncate">{[...u.kinds].slice(0, 3).join(', ')}</span>
                  <span className="font-bold text-primary-600">{u.events}</span>
                </button>
              ))}
              {!cohort.rows.length && <div className="p-8 text-center text-sm text-gray-400">No beta tester activity yet.</div>}
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
          <div className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Cohort top event kinds</div>
          <div className="space-y-1.5">
            {cohort.kinds.slice(0, 8).map((k) => (
              <div key={k.kind} className="flex items-center gap-3 text-sm">
                <span className="w-40 truncate text-gray-700 dark:text-gray-300">{k.kind}</span>
                <div className="flex-1 h-2 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round((k.count / (cohort.kinds[0]?.count || 1)) * 100)}%` }} />
                </div>
                <span className="font-bold text-primary-600 w-10 text-right">{k.count}</span>
              </div>
            ))}
            {!cohort.kinds.length && <div className="text-sm text-gray-400">No data.</div>}
          </div>
        </div>
      </>)}

      {view === 'analytics' && (
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
        <div className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Activity heatmap{selectedUser ? ` — ${selectedUser.username}` : ''}</div>
        <HeatmapGrid data={heatmap} />
      </div>
      )}

      {view === 'analytics' && (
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
      )}

      {(view === 'analytics' || view === 'users') && (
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
      )}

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
