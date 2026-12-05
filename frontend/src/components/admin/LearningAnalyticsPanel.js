import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, BarChart3, BookOpen, ChevronDown, ChevronRight, Download, RefreshCw, Search, Trash2, Users, Target, HelpCircle, Check, X, Brain } from 'lucide-react';
import { KIND_GUIDE, PURPOSE_GUIDE, ARCHITECTURE_NOTES } from './learningGuide';
import api from '../../services/api';
import { useUnlocks } from '../../hooks/useLearningUnlocks';
import ConfirmModal from '../../limbo/modals/ConfirmModal';

const fmtTime = (v) => (v ? new Date(v).toLocaleString() : '-');
const kindLabel = (k) => k.replace(/[._-]/g, ' ');
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = [...Array(24).keys()];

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
        {HOURS.map((h) => (
          <div key={h} className="text-[9px] text-gray-400 text-center">{h}</div>
        ))}
        {DAY_NAMES.map((d, di) => (
          <Fragment key={d}>
            <div className="text-[10px] text-gray-500 dark:text-gray-400 pr-1 text-right self-center">{d}</div>
            {HOURS.map((h) => {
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
  const [progress, setProgress] = useState([]);
  const [daily, setDaily] = useState([]);
  const [mdlCross, setMdlCross] = useState(null);
  const [tqItems, setTqItems] = useState([]);
  const [tqTotal, setTqTotal] = useState(0);
  const [tqStats, setTqStats] = useState(null);
  const [tqRules, setTqRules] = useState([]);
  const [tqStatus, setTqStatus] = useState('pending');
  const [tqSource, setTqSource] = useState('all');
  const [tqQ, setTqQ] = useState('');
  const [tqSel, setTqSel] = useState(() => new Set());
  const [retention, setRetention] = useState(null);
  const [quality, setQuality] = useState(null);
  const [health, setHealth] = useState(null);
  const [report, setReport] = useState(null);
  const [userDigest, setUserDigest] = useState(null);
  const [expandedPurpose, setExpandedPurpose] = useState(null);
  const [expandedKind, setExpandedKind] = useState(null);
  const [myPrefs, setMyPrefs] = useState({ optedOut: false });
  const [userInsights, setUserInsights] = useState(null);
  const [loading, setLoading] = useState(false);
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState('');
  const [userId, setUserId] = useState('');
  const [search, setSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState('');
  // AdminMDL — audience-separated digest, goals, expectation Q&A
  const unlocks = useUnlocks();
  const [digest, setDigest] = useState(null);
  const [goals, setGoals] = useState([]);
  const [expectations, setExpectations] = useState([]);
  const [audience, setAudience] = useState('admin');
  const [audProgress, setAudProgress] = useState([]);
  const [answers, setAnswers] = useState({});
  const [newGoal, setNewGoal] = useState('');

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

  // Training queue — unified review pipeline across all sources.
  const loadTraining = useCallback(async () => {
    try {
      const params = { status: tqStatus, limit: 100 };
      if (tqSource !== 'all') params.source = tqSource;
      if (tqQ) params.q = tqQ;
      const [queue, stats, rules] = await Promise.all([
        api.get('/training/admin/queue', { params }),
        api.get('/training/admin/stats'),
        api.get('/training/admin/rules'),
      ]);
      setTqItems(queue.data.items || []);
      setTqTotal(queue.data.total || 0);
      setTqStats(stats.data);
      setTqRules(rules.data || []);
      setTqSel(new Set());
    } catch { /* training endpoints may not exist on an older backend */ }
  }, [tqStatus, tqSource, tqQ]);

  const reviewItem = async (id, action) => {
    await api.post(`/training/admin/queue/${id}/${action}`).catch(() => {});
    loadTraining();
  };

  const reviewBulk = async (action) => {
    if (!tqSel.size) return;
    await api.post('/training/admin/queue/bulk', { ids: [...tqSel], action }).catch(() => {});
    loadTraining();
  };

  const saveRule = async (source, patch) => {
    const cur = tqRules.find((r) => r.source === source) || {};
    await api.put(`/training/admin/rules/${source}`, {
      autoApprove: patch.autoApprove ?? cur.auto_approve,
      minConfidence: patch.minConfidence ?? cur.min_confidence,
      maxPending: patch.maxPending ?? cur.max_pending,
      harvestCadence: patch.harvestCadence ?? cur.harvest_cadence,
    }).then((r) => setTqRules((rs) => rs.map((x) => (x.source === source ? r.data : x)))).catch(() => {});
  };

  const harvestSource = async (source) => {
    await api.post(`/training/admin/harvest/${source}`).catch(() => {});
    loadTraining();
  };

  const enableUnlock = async (id, enabled = true) => {
    await api.put(`/learning/admin/unlocks/${id}`, { enabled }).catch(() => {});
    api.get('/learning/admin/progress', { params: { days } }).then((r) => setProgress(r.data || [])).catch(() => {});
  };

  const runRollup = async () => {
    await api.post('/learning/admin/rollup/run', { days: 14 }).catch(() => {});
    api.get('/learning/admin/health').then((r) => setHealth(r.data)).catch(() => {});
  };

  // View-specific data — heatmap for analytics/cohort, audit+prefs for
  // controls, per-user learned profile for the users view.
  useEffect(() => {
    if (view === 'digest') {
      api.get('/learning/admin/progress', { params: { days } }).then((r) => setProgress(r.data || [])).catch(() => setProgress([]));
      api.get('/learning/admin/daily', { params: { days: 14 } }).then((r) => setDaily(r.data || [])).catch(() => setDaily([]));
      api.get('/learning/admin/mdl-cross', { params: { days } }).then((r) => setMdlCross(r.data)).catch(() => setMdlCross(null));
      api.get('/learning/admin/retention').then((r) => setRetention(r.data)).catch(() => setRetention(null));
      api.get('/learning/admin/insights-report', { params: { days } }).then((r) => setReport(r.data)).catch(() => setReport(null));
    } else if (view === 'guide' || view === 'controls') {
      api.get('/learning/admin/health').then((r) => setHealth(r.data)).catch(() => setHealth(null));
      api.get('/learning/admin/quality', { params: { days: 14 } }).then((r) => setQuality(r.data)).catch(() => setQuality(null));
      if (view === 'controls') {
        api.get('/learning/admin/audit').then((r) => setAudit(r.data || [])).catch(() => {});
        api.get('/learning/preferences').then((r) => setMyPrefs({ optedOut: r.data.optedOut })).catch(() => {});
      }
    } else if (view === 'training') {
      loadTraining();
    } else if (view === 'analytics') {
      api.get('/learning/admin/heatmap', { params: { days, group: 'all', ...(userId ? { userId } : {}) } })
        .then((r) => setHeatmap(r.data)).catch(() => setHeatmap(null));
    } else if (view === 'cohort') {
      api.get('/learning/admin/heatmap', { params: { days, group: 'beta' } })
        .then((r) => setHeatmap(r.data)).catch(() => setHeatmap(null));
    } else if (view === 'adminmdl') {
      api.get('/learning/admin/digest', { params: { days } }).then((r) => setDigest(r.data)).catch(() => setDigest(null));
      api.get('/learning/admin/goals').then((r) => setGoals(r.data.goals || [])).catch(() => setGoals([]));
      api.get('/learning/admin/expectations', { params: { status: 'all' } }).then((r) => setExpectations(r.data.expectations || [])).catch(() => setExpectations([]));
      api.get('/learning/admin/progress', { params: { days, audience } }).then((r) => setAudProgress(r.data || [])).catch(() => setAudProgress([]));
    }
  }, [view, days, userId, audience, loadTraining]);

  const reloadAdminMdl = () => {
    api.get('/learning/admin/goals').then((r) => setGoals(r.data.goals || [])).catch(() => {});
    api.get('/learning/admin/expectations', { params: { status: 'all' } }).then((r) => setExpectations(r.data.expectations || [])).catch(() => {});
  };
  const setGoalStatus = async (id, status) => { await api.patch(`/learning/admin/goals/${id}`, { status }).catch(() => {}); reloadAdminMdl(); };
  const addGoal = async () => {
    const title = newGoal.trim();
    if (!title) return;
    await api.post('/learning/admin/goals', { title }).catch(() => {});
    setNewGoal('');
    reloadAdminMdl();
  };
  const answerExpectation = async (id, status) => {
    await api.patch(`/learning/admin/expectations/${id}`, { status, answer: answers[id] || '' }).catch(() => {});
    setAnswers((a) => ({ ...a, [id]: '' }));
    reloadAdminMdl();
  };

  useEffect(() => {
    if (view === 'users' && userId) {
      api.get(`/learning/admin/insights/${userId}`, { params: { days } })
        .then((r) => setUserInsights(r.data)).catch(() => setUserInsights(null));
      api.get(`/learning/admin/user-digest/${userId}`, { params: { days } })
        .then((r) => setUserDigest(r.data)).catch(() => setUserDigest(null));
    } else {
      setUserInsights(null);
      setUserDigest(null);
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

  // Feature adoption — % of tracked users who produce each event kind.
  const featureAdoption = useMemo(() => {
    const kindUsers = {};
    const kindEvents = {};
    summary.forEach((r) => {
      kindEvents[r.kind] = (kindEvents[r.kind] || 0) + r.count;
      const set = kindUsers[r.kind] || new Set();
      set.add(r.userId);
      kindUsers[r.kind] = set;
    });
    const total = totals.users || 1;
    return Object.entries(kindEvents).map(([k, c]) => ({
      kind: k, events: c, users: kindUsers[k].size,
      adoption: Math.round((kindUsers[k].size / total) * 100),
    })).sort((a, b) => b.users - a.users || b.events - a.events);
  }, [summary, totals]);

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

      {view === 'training' && (<>
        {/* Pipeline health across all sources */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(() => {
            const pending = {};
            const approved = {};
            const auto = {};
            (tqStats?.queue || []).forEach((r) => {
              if (r.status === 'pending') pending[r.source] = (pending[r.source] || 0) + r.c;
              if (r.status === 'approved') { approved[r.source] = (approved[r.source] || 0) + r.c; auto[r.source] = (auto[r.source] || 0) + r.auto_c; }
            });
            const reviewed = {};
            (tqStats?.reviewedToday || []).forEach((r) => { reviewed[r.source] = r.c; });
            const sources = [...new Set(tqRules.map((r) => r.source).concat(Object.keys(pending)))];
            return sources.map((s) => (
              <div key={s} className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3">
                <div className="text-xs font-bold uppercase text-gray-400">{s}</div>
                <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">{pending[s] || 0}</div>
                <div className="text-[10px] text-gray-400">pending · {approved[s] || 0} approved ({auto[s] || 0} auto) · {reviewed[s] || 0} reviewed today</div>
              </div>
            ));
          })()}
          <div className="rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-900/20 p-3">
            <div className="text-xs font-bold uppercase text-violet-400">price training</div>
            <div className="text-2xl font-bold text-violet-700 dark:text-violet-300">{tqStats?.priceTrainingPending ?? '—'}</div>
            <div className="text-[10px] text-violet-400">pending price reviews (existing pipeline)</div>
          </div>
        </div>

        {/* Filters + harvest */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1">
            {['all', 'deals', 'weekly_ad', 'mdl', 'price', 'learning'].map((s) => (
              <button key={s} type="button" onClick={() => setTqSource(s)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold transition ${tqSource === s ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'}`}>
                {s === 'all' ? 'All sources' : s}
              </button>
            ))}
          </div>
          <div className="flex gap-1 ml-auto">
            {['pending', 'approved', 'rejected'].map((s) => (
              <button key={s} type="button" onClick={() => setTqStatus(s)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold transition ${tqStatus === s ? 'bg-emerald-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'}`}>
                {s}
              </button>
            ))}
          </div>
          <input value={tqQ} onChange={(e) => setTqQ(e.target.value)} placeholder="Search terms…"
            className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-sm w-36" />
          <span className="text-[10px] font-bold uppercase text-gray-400">Harvest:</span>
          <button type="button" onClick={() => harvestSource('deals')}
            className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-bold hover:bg-amber-600 transition"
            title="Pull store/product/category terms from deals & weekly ads into the queue">
            Deals
          </button>
          <button type="button" onClick={() => harvestSource('learning')}
            className="px-2.5 py-1.5 rounded-lg bg-violet-500 text-white text-xs font-bold hover:bg-violet-600 transition"
            title="Mine search terms & deal views from usage data into the queue">
            Usage
          </button>
          <button type="button" onClick={loadTraining} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700" title="Refresh">
            <RefreshCw size={14} />
          </button>
        </div>

        {/* Bulk bar */}
        {tqSel.size > 0 && (
          <div className="flex items-center gap-3 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800 px-3 py-2">
            <span className="text-sm font-semibold text-primary-700 dark:text-primary-300">{tqSel.size} selected</span>
            <button type="button" onClick={() => reviewBulk('approve')} className="px-3 py-1 rounded-lg bg-emerald-500 text-white text-xs font-bold">Approve all</button>
            <button type="button" onClick={() => reviewBulk('reject')} className="px-3 py-1 rounded-lg bg-red-500 text-white text-xs font-bold">Reject all</button>
            <button type="button" onClick={() => setTqSel(new Set())} className="ml-auto text-xs text-gray-500 hover:text-gray-700">Clear</button>
          </div>
        )}

        {/* Queue list */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
          <div className="px-4 py-2 border-b border-gray-200 dark:border-gray-700 flex items-center gap-3 text-xs font-bold uppercase text-gray-400">
            <input type="checkbox"
              checked={tqItems.length > 0 && tqItems.every((i) => tqSel.has(i.id))}
              onChange={(e) => setTqSel(e.target.checked ? new Set(tqItems.map((i) => i.id)) : new Set())} />
            <span className="flex-1">Term</span>
            <span>Confidence</span>
            <span className="w-28 text-right">{tqTotal} total</span>
          </div>
          <div className="max-h-80 overflow-y-auto scrollbar-3d">
            {tqItems.map((item) => {
              const p = item.payload || {};
              return (
                <div key={item.id} className="flex items-center gap-3 px-4 py-2 border-b border-gray-100 dark:border-gray-700/60 text-sm">
                  {tqStatus === 'pending' && (
                    <input type="checkbox" checked={tqSel.has(item.id)}
                      onChange={(e) => {
                        const next = new Set(tqSel);
                        if (e.target.checked) next.add(item.id); else next.delete(item.id);
                        setTqSel(next);
                      }} />
                  )}
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 font-bold w-16 text-center shrink-0">{item.source}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300 font-bold shrink-0">{p.kind}</span>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate text-gray-800 dark:text-gray-200">{p.term}</div>
                    <div className="text-[10px] text-gray-400 truncate">
                      {item.suggested_by_name ? `by ${item.suggested_by_name} · ` : ''}
                      {p.context && Object.keys(p.context).length > 0 ? Object.entries(p.context).map(([k, v]) => `${k}:${v}`).join(' ') : ''}
                      {item.auto_approved ? ' · auto-approved' : ''}
                    </div>
                  </div>
                  <div className="w-16 shrink-0">
                    <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                      <div className={`h-full rounded-full ${item.confidence >= 0.7 ? 'bg-emerald-500' : item.confidence >= 0.5 ? 'bg-amber-500' : 'bg-gray-400'}`}
                        style={{ width: `${Math.round(item.confidence * 100)}%` }} />
                    </div>
                    <div className="text-[9px] text-gray-400 text-center">{Math.round(item.confidence * 100)}%</div>
                  </div>
                  {tqStatus === 'pending' ? (
                    <div className="flex gap-1 shrink-0">
                      <button type="button" onClick={() => reviewItem(item.id, 'approve')}
                        className="px-2 py-1 rounded-lg bg-emerald-500 text-white text-xs font-bold hover:bg-emerald-600">✓</button>
                      <button type="button" onClick={() => reviewItem(item.id, 'reject')}
                        className="px-2 py-1 rounded-lg bg-red-500 text-white text-xs font-bold hover:bg-red-600">✗</button>
                    </div>
                  ) : (
                    <span className="text-[10px] text-gray-400 shrink-0 w-16 text-right">
                      {item.reviewed_by_name || (item.auto_approved ? 'auto' : '—')}
                    </span>
                  )}
                </div>
              );
            })}
            {!tqItems.length && <div className="p-8 text-center text-sm text-gray-400">Queue is empty — nothing pending review.</div>}
          </div>
        </div>

        {/* Per-source offload rules */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-gray-200 dark:border-gray-700 font-semibold text-sm">
            Offload rules — auto-approve high-confidence items so you don't drown in reviews
          </div>
          {tqRules.map((r) => (
            <div key={r.source} className="flex flex-wrap items-center gap-3 px-4 py-2 border-b border-gray-100 dark:border-gray-700/60 text-sm">
              <span className="w-20 font-semibold text-gray-700 dark:text-gray-300">{r.source}</span>
              <label className="flex items-center gap-1.5 text-xs text-gray-500">
                <input type="checkbox" checked={r.auto_approve} onChange={(e) => saveRule(r.source, { autoApprove: e.target.checked })} />
                auto-approve
              </label>
              <label className="flex items-center gap-1.5 text-xs text-gray-500">
                ≥ confidence
                <select value={r.min_confidence} onChange={(e) => saveRule(r.source, { minConfidence: Number(e.target.value) })}
                  className="px-1.5 py-0.5 rounded border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-xs">
                  {[0.95, 0.9, 0.8, 0.7].map((c) => <option key={c} value={c}>{Math.round(c * 100)}%</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1.5 text-xs text-gray-500">
                max pending
                <select value={r.max_pending} onChange={(e) => saveRule(r.source, { maxPending: Number(e.target.value) })}
                  className="px-1.5 py-0.5 rounded border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-xs">
                  {[100, 250, 500, 1000, 2500].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1.5 text-xs text-gray-500">
                harvest
                <select value={r.harvest_cadence || 'off'} onChange={(e) => saveRule(r.source, { harvestCadence: e.target.value })}
                  className="px-1.5 py-0.5 rounded border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-xs">
                  <option value="off">off</option>
                  <option value="daily">daily</option>
                  <option value="weekly">weekly</option>
                </select>
              </label>
              {r.last_harvest_at && <span className="text-[10px] text-gray-400">last {new Date(r.last_harvest_at).toLocaleDateString()}</span>}
            </div>
          ))}
        </div>
      </>)}

      {view === 'adminmdl' && (<>
        {/* AdminMDL — admin learning kept separate from beta/user learning.
            Audience cards → hints → goals → expectation Q&A → digestables. */}

        {/* Audience split — admin data is the priority pool while testers are quiet */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          {[
            ['admin', 'Admins', 'text-violet-500', 'bg-violet-500/10'],
            ['beta', 'Beta testers', 'text-cyan-500', 'bg-cyan-500/10'],
            ['user', 'Users', 'text-gray-500', 'bg-gray-500/10'],
          ].map(([key, label, tc, bg]) => {
            const a = digest?.audiences?.[key] || {};
            return (
              <div key={key} className={`rounded-xl ${bg} p-3`}>
                <div className={`text-[10px] font-bold uppercase ${tc}`}>{label}</div>
                <div className="text-lg font-bold text-gray-800 dark:text-gray-100">{a.events30d || 0}</div>
                <div className="text-[10px] text-gray-500 dark:text-gray-400">
                  {a.events7d || 0} this week · {a.users || 0} user{a.users === 1 ? '' : 's'}
                </div>
              </div>
            );
          })}
        </div>

        {/* beta-cohort unlock — release-impact comparison strip */}
        {unlocks['beta-cohort'] && digest?.audiences && (() => {
          const b = digest.audiences.beta || {};
          const a = digest.audiences.admin || {};
          const total = (a.events7d || 0) + (b.events7d || 0);
          const share = total ? Math.round(((b.events7d || 0) / total) * 100) : 0;
          return (
            <div className="rounded-xl border border-cyan-200 dark:border-cyan-800/50 bg-cyan-50/60 dark:bg-cyan-900/10 px-3 py-2 mb-4 flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
              <span className="text-[11px] text-cyan-800 dark:text-cyan-200">
                Beta cohort produces <b>{share}%</b> of tracked weekly activity
                ({b.events7d || 0} beta vs {a.events7d || 0} admin events this week)
                {share >= 40 ? ' — release-impact comparisons are statistically meaningful.' : ' — still thin; admin data leads until cohort activity grows.'}
              </span>
            </div>
          );
        })()}

        {/* Computed hints — what the data says */}
        {(digest?.hints || []).length > 0 && (
          <div className="space-y-1.5 mb-4">
            {digest.hints.map((h) => (
              <div key={h.id} className={`rounded-lg border px-3 py-2 text-xs ${
                h.level === 'warn' ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300'
                : h.level === 'suggest' ? 'border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-900/20 text-violet-700 dark:text-violet-300'
                : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300'
              }`}>
                <div className="font-semibold">{h.title}</div>
                <div className="opacity-80 mt-0.5">{h.detail}</div>
              </div>
            ))}
          </div>
        )}

        {/* Goals — tasks the system tracks for the admin */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 mb-4">
          <div className="flex items-center gap-2 mb-2">
            <Target className="w-4 h-4 text-violet-500" />
            <span className="text-xs font-bold text-gray-800 dark:text-gray-100">Admin goals</span>
            <span className="text-[10px] text-gray-400 ml-auto">{goals.filter((g) => g.status === 'active').length} active</span>
          </div>
          <div className="space-y-1.5">
            {goals.map((g) => (
              <div key={g.id} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${g.status !== 'active' ? 'opacity-50' : 'bg-gray-50 dark:bg-gray-700/40'}`}>
                <button type="button" onClick={() => setGoalStatus(g.id, g.status === 'done' ? 'active' : 'done')} title={g.status === 'done' ? 'Reopen' : 'Mark done'}
                  className={`shrink-0 w-5 h-5 rounded-full border flex items-center justify-center ${g.status === 'done' ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300 dark:border-gray-500 text-transparent hover:border-emerald-400'}`}>
                  <Check className="w-3 h-3" />
                </button>
                <div className="flex-1 min-w-0">
                  <div className={`text-xs font-semibold truncate ${g.status === 'done' ? 'line-through text-gray-400' : 'text-gray-800 dark:text-gray-100'}`}>{g.title}</div>
                  {g.detail && <div className="text-[10px] text-gray-400 truncate">{g.detail}</div>}
                  {g.kind && g.status === 'active' && (
                    <div className="mt-1 h-1 rounded-full bg-gray-200 dark:bg-gray-600 overflow-hidden">
                      <div className="h-full bg-violet-500 transition-all" style={{ width: `${g.pct}%` }} />
                    </div>
                  )}
                </div>
                {g.kind && <span className="text-[10px] text-gray-400 shrink-0">{g.progress}/{g.target}</span>}
                <button type="button" onClick={() => setGoalStatus(g.id, 'dismissed')} title="Dismiss"
                  className="shrink-0 p-1 text-gray-300 hover:text-red-400"><X className="w-3 h-3" /></button>
              </div>
            ))}
          </div>
          <div className="flex gap-1.5 mt-2">
            <input value={newGoal} onChange={(e) => setNewGoal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addGoal()}
              placeholder="Add a goal…"
              className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 placeholder-gray-400" />
            <button type="button" onClick={addGoal} disabled={!newGoal.trim()}
              className="px-2.5 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-600 text-white text-xs font-semibold disabled:opacity-40">Add</button>
          </div>
        </div>

        {/* Expectations — "what did you expect?" capture feed */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 mb-4">
          <div className="flex items-center gap-2 mb-2">
            <HelpCircle className="w-4 h-4 text-amber-500" />
            <span className="text-xs font-bold text-gray-800 dark:text-gray-100">Expectations</span>
            <span className="text-[10px] text-gray-400 ml-auto">
              {digest?.expectationStats ? `${digest.expectationStats.answered} mined · ` : ''}
              {expectations.filter((e) => e.status === 'pending').length} pending
            </span>
          </div>
          {expectations.filter((e) => e.status === 'pending').map((e) => (
            <div key={e.id} className="rounded-lg bg-amber-50 dark:bg-amber-900/15 border border-amber-200 dark:border-amber-800/40 p-2.5 mb-1.5">
              <div className="text-xs font-semibold text-gray-800 dark:text-gray-100">{e.prompt}</div>
              <div className="text-[10px] text-gray-400 mt-0.5">
                {e.context?.element ? `${e.context.element} · ` : ''}{fmtTime(e.asked_at)}
              </div>
              <div className="flex gap-1.5 mt-1.5">
                <input value={answers[e.id] || ''} onChange={(ev) => setAnswers((a) => ({ ...a, [e.id]: ev.target.value }))}
                  onKeyDown={(ev) => ev.key === 'Enter' && answers[e.id]?.trim() && answerExpectation(e.id, 'answered')}
                  placeholder="What did you expect?"
                  className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 placeholder-gray-400" />
                <button type="button" onClick={() => answerExpectation(e.id, 'answered')} disabled={!answers[e.id]?.trim()}
                  className="px-2 py-1 rounded-md bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold disabled:opacity-40">Answer</button>
                <button type="button" onClick={() => answerExpectation(e.id, 'dismissed')} title="Dismiss"
                  className="px-1.5 py-1 rounded-md text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700"><X className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          ))}
          {expectations.filter((e) => e.status === 'answered').slice(0, 5).map((e) => (
            <div key={e.id} className="flex items-start gap-2 px-2 py-1.5 text-[11px] text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700/50 last:border-0">
              <Check className="w-3 h-3 text-emerald-500 mt-0.5 shrink-0" />
              <span className="flex-1 min-w-0"><span className="text-gray-400">{e.prompt}</span> → <span className="text-gray-700 dark:text-gray-200">{e.answer}</span></span>
            </div>
          ))}
          {!expectations.length && <div className="text-[11px] text-gray-400 py-2 text-center">No expectation prompts yet — they appear when you dead-click or repeat an action expecting something.</div>}
        </div>

        {/* Digestables — audience-scoped capability unlocks */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3">
          <div className="flex items-center gap-2 mb-2">
            <Brain className="w-4 h-4 text-cyan-500" />
            <span className="text-xs font-bold text-gray-800 dark:text-gray-100">Digestable features</span>
            <div className="ml-auto flex gap-1">
              {[['admin', 'Admin'], ['beta', 'Beta'], ['all', 'All']].map(([k, label]) => (
                <button key={k} type="button" onClick={() => setAudience(k)}
                  className={`px-2 py-1 rounded-md text-[10px] font-bold ${audience === k ? 'bg-cyan-500 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            {audProgress.map((p) => (
              <div key={p.id} className="rounded-lg bg-gray-50 dark:bg-gray-700/40 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="flex-1 min-w-0 text-xs font-semibold text-gray-800 dark:text-gray-100 truncate">{p.label}</span>
                  <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                    p.status === 'ready' ? 'bg-emerald-500/15 text-emerald-600'
                    : p.status === 'warming' ? 'bg-amber-500/15 text-amber-600'
                    : 'bg-gray-500/10 text-gray-400'}`}>{p.status}</span>
                  {p.enabled && <span className="text-[9px] font-bold text-emerald-500">ON</span>}
                  <button type="button" disabled={p.status !== 'ready' && !p.enabled}
                    onClick={() => enableUnlock(p.id, !p.enabled).then(() => api.get('/learning/admin/progress', { params: { days, audience } }).then((r) => setAudProgress(r.data || [])).catch(() => {}))}
                    className={`px-2 py-1 rounded-md text-[10px] font-bold disabled:opacity-30 ${
                      p.enabled ? 'bg-gray-200 dark:bg-gray-600 text-gray-600 dark:text-gray-200' : 'bg-cyan-500 text-white'}`}>
                    {p.enabled ? 'Disable' : 'Enable'}
                  </button>
                </div>
                <div className="mt-1 h-1 rounded-full bg-gray-200 dark:bg-gray-600 overflow-hidden">
                  <div className={`h-full transition-all ${p.status === 'ready' ? 'bg-emerald-500' : 'bg-cyan-400'}`} style={{ width: `${p.pct}%` }} />
                </div>
                <div className="text-[10px] text-gray-400 mt-1 truncate">{p.unlock}</div>
              </div>
            ))}
          </div>
        </div>
      </>)}

      {view === 'controls' && (<>
        {/* Learning health — proof the guardrails work */}
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/10 p-4">
          <div className="flex items-center justify-between mb-2">
            <div className="font-semibold text-emerald-800 dark:text-emerald-200">Learning health</div>
            <button type="button" onClick={runRollup}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700"
              title="Rebuild daily rollups for the last 14 days now">
              Run rollup now
            </button>
          </div>
          {health ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div><div className="text-lg font-bold text-gray-900 dark:text-gray-100">{health.ingest?.stored || 0}/min</div><div className="text-gray-500">events ingested</div></div>
              <div><div className="text-lg font-bold text-gray-900 dark:text-gray-100">{health.ingest?.shed || 0}/min</div><div className="text-gray-500">passive shed</div></div>
              <div><div className="text-lg font-bold text-gray-900 dark:text-gray-100">{health.trainingQueuePending || 0}</div><div className="text-gray-500">training pending</div></div>
              <div><div className="text-lg font-bold text-gray-900 dark:text-gray-100">{((health.table?.bytes || 0) / 1048576).toFixed(1)} MB</div><div className="text-gray-500">{health.table?.events || 0} rows</div></div>
              <div className="col-span-full text-[11px] text-gray-500 dark:text-gray-400">
                Limits: {health.limits?.perUserPerMin}/min per user · {health.limits?.globalPerMin}/min global · {health.limits?.maxPayloadBytes}B payload cap
                {health.rollup?.lastRun && ` · last rollup ${new Date(health.rollup.lastRun).toLocaleTimeString()} (${health.rollup.lastResult?.rolled || 0} rows, purged ${(health.rollup.lastResult?.passivePurged || 0) + (health.rollup.lastResult?.expiredPurged || 0)})`}
              </div>
            </div>
          ) : <div className="text-sm text-gray-400">Loading health…</div>}
        </div>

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

      {view === 'digest' && (<>
        {/* What the data unlocks — readiness per purpose */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {progress.map((p) => {
            const meta = {
              ready: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
              warming: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
              collecting: 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
            }[p.status] || '';
            const bar = { ready: 'bg-emerald-500', warming: 'bg-amber-500', collecting: 'bg-primary-400' }[p.status];
            const guide = PURPOSE_GUIDE[p.id];
            const open = expandedPurpose === p.id;
            return (
              <div key={p.id} className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">{p.label}</div>
                  <div className="flex items-center gap-1 shrink-0">
                    {p.enabled && <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300">on</span>}
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${meta}`}>{p.status}</span>
                  </div>
                </div>
                <div className="mt-1.5 text-[11px] text-gray-500 dark:text-gray-400 leading-snug">{p.unlock}</div>
                <div className="mt-2 h-1.5 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${bar}`} style={{ width: `${p.pct}%` }} />
                </div>
                <div className="mt-1 text-[10px] text-gray-400">{p.pct}% · {p.usersReady} user{p.usersReady === 1 ? '' : 's'} ready · {p.eventsSoFar} events</div>
                <div className="mt-2 flex items-center gap-2">
                  {p.status === 'ready' && !p.enabled && (
                    <button type="button" onClick={() => enableUnlock(p.id)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500 text-white text-[11px] font-bold hover:bg-emerald-600 transition">
                      Enable now
                    </button>
                  )}
                  {p.enabled && (
                    <button type="button" onClick={() => enableUnlock(p.id, false)}
                      className="px-2.5 py-1 rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-[11px] font-bold hover:bg-gray-300 transition">
                      Disable
                    </button>
                  )}
                  {guide && (
                    <button type="button" onClick={() => setExpandedPurpose(open ? null : p.id)}
                      className="ml-auto flex items-center gap-0.5 text-[11px] text-primary-600 dark:text-primary-400 font-semibold">
                      {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />} details
                    </button>
                  )}
                </div>
                {open && guide && (
                  <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-700 space-y-1.5 text-[11px]">
                    <div><span className="font-bold text-gray-600 dark:text-gray-300">What it is:</span> <span className="text-gray-500 dark:text-gray-400">{guide.what}</span></div>
                    <div><span className="font-bold text-gray-600 dark:text-gray-300">How it works:</span> <span className="text-gray-500 dark:text-gray-400">{guide.how}</span></div>
                    <div><span className="font-bold text-gray-600 dark:text-gray-300">How to use it:</span> <span className="text-gray-500 dark:text-gray-400">{guide.use}</span></div>
                    <div><span className="font-bold text-gray-600 dark:text-gray-300">Data needed:</span> <span className="text-gray-500 dark:text-gray-400">{guide.need}</span></div>
                  </div>
                )}
              </div>
            );
          })}
          {!progress.length && <div className="col-span-full p-6 text-center text-sm text-gray-400">Loading unlock progress…</div>}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Daily activity trend */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
            <div className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Daily activity — last 14 days</div>
            <div className="flex items-end gap-1 h-28">
              {daily.map((d) => {
                const max = Math.max(...daily.map((x) => x.events), 1);
                return (
                  <div key={d.day} className="flex-1 flex flex-col items-center gap-1" title={`${d.day}: ${d.events} events, ${d.users} users`}>
                    <div className="w-full rounded-t bg-primary-500/80" style={{ height: `${Math.max(4, (d.events / max) * 100)}%` }} />
                    <span className="text-[8px] text-gray-400">{String(d.day).slice(5)}</span>
                  </div>
                );
              })}
              {!daily.length && <div className="text-sm text-gray-400">No daily data yet.</div>}
            </div>
          </div>

          {/* Feature adoption — what people actually use */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
            <div className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Feature adoption</div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto scrollbar-3d">
              {featureAdoption.slice(0, 10).map((f) => (
                <div key={f.kind} className="flex items-center gap-3 text-sm">
                  <span className="w-36 truncate text-gray-700 dark:text-gray-300" title={f.kind}>{f.kind}</span>
                  <div className="flex-1 h-2 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                    <div className="h-full rounded-full bg-primary-500" style={{ width: `${f.adoption}%` }} />
                  </div>
                  <span className="text-xs text-gray-500 w-16 text-right">{f.adoption}% · {f.users}u</span>
                </div>
              ))}
              {!featureAdoption.length && <div className="text-sm text-gray-400">No adoption data yet.</div>}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Retention — are users coming back? */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
            <div className="font-semibold text-gray-900 dark:text-gray-100 mb-1">Retention — who comes back</div>
            <div className="text-[10px] text-gray-400 mb-3">New vs returning active users per week (from daily rollups)</div>
            <div className="space-y-1.5">
              {(retention?.perWeek || []).map((w) => (
                <div key={w.week} className="flex items-center gap-2 text-xs">
                  <span className="w-16 text-gray-500">{w.week.slice(5)}</span>
                  <div className="flex-1 flex h-3 rounded overflow-hidden bg-gray-100 dark:bg-gray-700">
                    <div className="bg-emerald-500" style={{ width: `${w.active ? (w.returning / w.active) * 100 : 0}%` }} title={`${w.returning} returning`} />
                    <div className="bg-primary-400" style={{ width: `${w.active ? (w.newUsers / w.active) * 100 : 0}%` }} title={`${w.newUsers} new`} />
                  </div>
                  <span className="w-20 text-right text-gray-500">{w.active} ({w.newUsers} new)</span>
                </div>
              ))}
              {!(retention?.perWeek || []).length && <div className="text-sm text-gray-400">No retention data yet — rollups build nightly.</div>}
            </div>
            {(retention?.curve || []).length > 0 && (
              <div className="mt-3 pt-2 border-t border-gray-100 dark:border-gray-700 text-[11px] text-gray-500 dark:text-gray-400">
                {retention.curve.slice(-3).map((c) => (
                  <div key={c.cohortWeek}>
                    Week of {c.cohortWeek.slice(5)}: {c.size} new users → {c.later.map((l) => `${l.pct}%`).join(' → ')} still active
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Insights report — what the data says, in plain language */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
            <div className="font-semibold text-gray-900 dark:text-gray-100 mb-1">What the data says</div>
            <div className="text-[10px] text-gray-400 mb-3">Data-derived recommendations — UX friction, premium candidates, weak features</div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto scrollbar-3d">
              {(report?.recommendations || []).map((r) => (
                <div key={r} className={`text-xs px-2.5 py-1.5 rounded-lg leading-snug ${
                  r.startsWith('High engagement') ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300'
                  : r.startsWith('Low adoption') ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300'
                  : 'bg-gray-50 dark:bg-gray-700/50 text-gray-600 dark:text-gray-300'}`}>
                  {r}
                </div>
              ))}
              {!(report?.recommendations || []).length && <div className="text-sm text-gray-400">Collecting data — recommendations appear once patterns emerge.</div>}
            </div>
            {(report?.adoption || []).length > 0 && (
              <div className="mt-2 text-[10px] text-gray-400">
                Engagement score = adoption% × avg events/user across {report.totals?.total_users || 0} users
              </div>
            )}
          </div>
        </div>

        {/* MDL cross-integration */}
        {mdlCross && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 font-semibold flex items-center justify-between">
              <span>MDL ↔ Learning cross-integration</span>
              <span className="text-xs font-normal text-gray-400">
                {mdlCross.totals?.pending || 0} pending · {mdlCross.totals?.approved || 0} approved · {mdlCross.totals?.total_uses || 0} term uses
              </span>
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2">
              <div className="max-h-64 overflow-y-auto scrollbar-3d">
                {(mdlCross.users || []).map((u) => (
                  <div key={u.id} className="flex items-center gap-3 px-4 py-2 border-b border-gray-100 dark:border-gray-700/60 text-sm">
                    <div className="w-28 min-w-0">
                      <div className="font-medium truncate text-gray-800 dark:text-gray-200">{u.username}</div>
                      <div className="flex gap-1">{badge(u)}</div>
                    </div>
                    <span className="text-xs text-gray-500 flex-1">{u.events} app events</span>
                    <span className="text-xs text-violet-600 dark:text-violet-300 font-semibold" title="Terms they taught MDL / approved">{u.terms_taught} terms · {u.terms_approved} ok</span>
                    <span className="text-xs text-emerald-600 dark:text-emerald-300 font-semibold" title="Times their learned terms got used">{u.term_uses} uses</span>
                  </div>
                ))}
                {!(mdlCross.users || []).length && <div className="p-6 text-center text-sm text-gray-400">No MDL contributors yet.</div>}
              </div>
              <div className="border-l border-gray-100 dark:border-gray-700/60 max-h-64 overflow-y-auto scrollbar-3d">
                <div className="px-4 py-2 text-xs font-bold uppercase text-gray-400">Most-used learned terms</div>
                {(mdlCross.topTerms || []).map((t) => (
                  <div key={`${t.kind}-${t.term}`} className="flex items-center gap-2 px-4 py-1.5 text-sm">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300 font-bold">{t.kind}</span>
                    <span className="flex-1 truncate text-gray-700 dark:text-gray-300">{t.term}</span>
                    <span className={`text-[10px] font-bold ${t.status === 'approved' ? 'text-emerald-500' : t.status === 'pending' ? 'text-amber-500' : 'text-red-400'}`}>{t.status}</span>
                    <span className="font-bold text-primary-600">×{t.usage_count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </>)}

      {view === 'guide' && (<>
        {/* What the system knows — every signal explained with live counts */}
        <div className="rounded-xl border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/10 p-4 flex items-start gap-3">
          <BookOpen size={18} className="text-primary-500 shrink-0 mt-0.5" />
          <div className="text-xs text-primary-700 dark:text-primary-300 leading-relaxed">
            <b>Data dictionary.</b> Every signal the app collects, what it's for, how much you need, and where it gets used.
            Live counts merge in from the current data so you can see exactly what you have right now.
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {KIND_GUIDE.map((g) => {
            const live = featureAdoption.find((f) => g.kind.split(' / ').includes(f.kind));
            const open = expandedKind === g.kind;
            return (
              <button key={g.kind} type="button" onClick={() => setExpandedKind(open ? null : g.kind)}
                className="text-left rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 hover:border-primary-300 dark:hover:border-primary-700 transition">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300 font-mono font-bold">{g.kind}</span>
                  <span className="font-semibold text-sm text-gray-900 dark:text-gray-100 flex-1">{g.title}</span>
                  {live && <span className="text-[10px] text-gray-400 font-bold">{live.events} events · {live.users}u</span>}
                  {open ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
                </div>
                <div className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">{g.collect}</div>
                {open && (
                  <div className="mt-2.5 pt-2.5 border-t border-gray-100 dark:border-gray-700 space-y-1.5 text-[11px]">
                    <div><span className="font-bold text-gray-600 dark:text-gray-300">Payload:</span> <span className="text-gray-500 dark:text-gray-400 font-mono">{g.fields.join(', ')}</span></div>
                    <div><span className="font-bold text-gray-600 dark:text-gray-300">Powers:</span> <span className="text-gray-500 dark:text-gray-400">{g.powers}</span></div>
                    <div><span className="font-bold text-gray-600 dark:text-gray-300">Needed:</span> <span className="text-gray-500 dark:text-gray-400">{g.threshold}</span></div>
                    <div><span className="font-bold text-gray-600 dark:text-gray-300">Used by:</span> <span className="text-gray-500 dark:text-gray-400">{g.consumers.join(' · ')}</span></div>
                    <div><span className="font-bold text-gray-600 dark:text-gray-300">Volume:</span> <span className="text-gray-500 dark:text-gray-400">{g.volume}</span></div>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Data quality — can you trust what you're seeing */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
          <div className="font-semibold text-gray-900 dark:text-gray-100 mb-2">Data quality — can you trust it</div>
          {quality ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div><div className="text-lg font-bold">{quality.totals?.rows_total || 0}</div><div className="text-gray-500">raw events stored</div></div>
              <div><div className="text-lg font-bold">{quality.totals?.users_total || 0}</div><div className="text-gray-500">users seen</div></div>
              <div><div className="text-lg font-bold">{quality.payload?.emptyPct || 0}%</div><div className="text-gray-500">empty payloads</div></div>
              <div><div className="text-lg font-bold">{quality.payload?.truncatedPct || 0}%</div><div className="text-gray-500">truncated payloads</div></div>
            </div>
          ) : <div className="text-sm text-gray-400">Loading quality…</div>}
          {(quality?.kindMix || []).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {quality.kindMix.map((k) => (
                <span key={k.kind} className="text-[10px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 font-mono">{k.kind} ×{k.events}</span>
              ))}
            </div>
          )}
        </div>

        {/* How the pipeline works */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
          <div className="font-semibold text-gray-900 dark:text-gray-100 mb-2">How the pipeline works</div>
          <ul className="space-y-1.5">
            {ARCHITECTURE_NOTES.map((n) => (
              <li key={n.slice(0, 30)} className="text-[11px] text-gray-600 dark:text-gray-400 leading-snug flex gap-2">
                <span className="text-primary-500 shrink-0">•</span>{n}
              </li>
            ))}
          </ul>
          {health && (
            <div className="mt-3 pt-2 border-t border-gray-100 dark:border-gray-700 text-[10px] text-gray-400">
              Live: {health.ingest?.stored || 0} events/min ingested · {health.ingest?.shed || 0} shed · {((health.table?.bytes || 0) / 1048576).toFixed(1)} MB stored
              {health.rollup?.lastRun && ` · last rollup ${new Date(health.rollup.lastRun).toLocaleTimeString()}`}
            </div>
          )}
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
            {userDigest && (
              <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <div><div className="text-xs text-gray-400">Sessions</div><div className="font-bold">{userDigest.sessions?.starts || 0}</div></div>
                <div><div className="text-xs text-gray-400">Avg session</div><div className="font-bold">{userDigest.sessions?.avg_min ? `${userDigest.sessions.avg_min}m` : '—'}</div></div>
                <div><div className="text-xs text-gray-400">Contributes to</div><div className="font-bold text-emerald-600 dark:text-emerald-300 text-xs leading-snug">{(userDigest.contributing || []).length ? userDigest.contributing.join(', ') : '—'}</div></div>
                <div><div className="text-xs text-gray-400">Last seen</div><div className="font-bold">{fmtTime(userDigest.lastSeen)}</div></div>
              </div>
            )}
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
