import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, ChevronDown, Plus, X, RefreshCw, Crown, Users, ShieldCheck,
  CheckCircle2, Ban, FlaskConical, Globe, Trash2, Loader2, ToggleRight,
} from 'lucide-react';
import api from '../../services/api';

export const STATE_STYLE = {
  disabled:      { cls: 'bg-gray-500/15 text-gray-500 dark:text-gray-400',   Icon: Ban,          label: 'Disabled' },
  admin_testing: { cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400', Icon: FlaskConical, label: 'Admin testing' },
  beta:          { cls: 'bg-violet-500/15 text-violet-600 dark:text-violet-400', Icon: Users,     label: 'Beta' },
  live:          { cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400', Icon: Globe,  label: 'Live' },
  premium:       { cls: 'bg-yellow-500/15 text-yellow-600 dark:text-yellow-400', Icon: Crown,     label: 'Premium' },
  deprecated:    { cls: 'bg-red-500/15 text-red-600 dark:text-red-400',      Icon: Ban,          label: 'Deprecated' },
};

export const STATE_ORDER = ['disabled', 'admin_testing', 'beta', 'live', 'premium', 'deprecated'];

const changed = () => window.dispatchEvent(new CustomEvent('features:changed'));

const Chip = ({ children, cls }) => (
  <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${cls}`}>{children}</span>
);

/** Shared flag state selector — used in the table and inline wiki cards. */
export const StateSelect = ({ flag, onSaved }) => {
  const [saving, setSaving] = useState(false);
  const set = async (state) => {
    if (state === flag.state || saving) return;
    setSaving(true);
    try {
      await api.put(`/features/admin/feature/${encodeURIComponent(flag.feature_key)}`, { state });
      changed();
      onSaved?.();
    } catch { /* surfaced by refetch */ }
    setSaving(false);
  };
  return (
    <select
      value={flag.state || 'live'}
      onChange={(e) => set(e.target.value)}
      disabled={saving}
      className="text-[11px] font-semibold rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1.5 py-1 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
    >
      {STATE_ORDER.map((s) => <option key={s} value={s}>{STATE_STYLE[s].label}</option>)}
    </select>
  );
};

/** Compact flag card rendered inside expanded wiki entries. */
export const FlagCard = ({ flag, onSaved, onManage }) => {
  const st = STATE_STYLE[flag?.state || 'live'] || STATE_STYLE.live;
  if (!flag) {
    return (
      <div className="mt-2 rounded-lg border border-dashed border-gray-300 dark:border-gray-600 p-2 text-[10px] text-gray-400">
        No flag linked — run "Sync wiki" in the Flags tab to make this feature flaggable.
      </div>
    );
  }
  return (
    <div className="mt-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-900/20 p-2 space-y-1.5">
      <div className="flex items-center gap-2 flex-wrap">
        <Chip cls={st.cls}>{st.label}</Chip>
        <code className="text-[10px] text-gray-500 dark:text-gray-400">{flag.feature_key}</code>
        {flag.is_premium && <Chip cls="bg-yellow-500/15 text-yellow-600 dark:text-yellow-400">premium</Chip>}
        <span className="flex-1" />
        <StateSelect flag={flag} onSaved={onSaved} />
      </div>
      <div className="flex items-center gap-2 flex-wrap text-[10px] text-gray-500 dark:text-gray-400">
        <span>Min tier: <b className="text-gray-700 dark:text-gray-300">{flag.min_tier || 'guest'}</b></span>
        <span>·</span>
        <span>{flag.overrides?.length || 0} override{(flag.overrides?.length || 0) === 1 ? '' : 's'}</span>
        {flag.admin_only && <><span>·</span><span>admin only</span></>}
        {flag.hide_from_beta && <><span>·</span><span>hidden from beta</span></>}
        <span className="flex-1" />
        {onManage && (
          <button type="button" onClick={onManage} className="font-semibold text-indigo-500 hover:text-indigo-400">
            Manage overrides →
          </button>
        )}
      </div>
    </div>
  );
};

/** Override manager for one flag row. */
const OverridesPanel = ({ flag, groups, onChanged }) => {
  const [adding, setAdding] = useState(false);
  const [targetType, setTargetType] = useState('user');
  const [target, setTarget] = useState('');
  const [effect, setEffect] = useState('allow');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState([]);

  useEffect(() => {
    if (targetType !== 'user' || target.trim().length < 2) { setSuggestions([]); return undefined; }
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get('/features/admin/user-search', { params: { q: target.trim() } });
        setSuggestions(data.users || []);
      } catch { setSuggestions([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [target, targetType]);

  const add = async () => {
    const t = targetType === 'user' ? target.trim() : target;
    if (!t || busy) return;
    setBusy(true);
    try {
      await api.post(`/features/admin/feature/${encodeURIComponent(flag.feature_key)}/overrides`, {
        targetType, target: t, effect, reason: reason.trim() || undefined,
      });
      setTarget(''); setReason(''); setAdding(false);
      changed();
      onChanged();
    } catch (e) { alert(e.response?.data?.error || 'Failed to add override'); }
    setBusy(false);
  };

  const remove = async (id) => {
    try {
      await api.delete(`/features/admin/override/${id}`);
      changed();
      onChanged();
    } catch { /* ignore */ }
  };

  return (
    <div className="space-y-1.5">
      {(flag.overrides || []).map((o) => (
        <div key={o.id} className="flex items-center gap-2 text-[11px] bg-gray-50 dark:bg-gray-800/60 rounded-lg px-2 py-1.5">
          <Chip cls={o.effect === 'allow' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-red-500/15 text-red-600 dark:text-red-400'}>
            {o.effect === 'allow' ? 'allow' : 'deny'}
          </Chip>
          {o.target_type === 'user'
            ? <><Users className="w-3 h-3 text-gray-400" /><b>{o.target_username || `#${o.target}`}</b></>
            : <><ShieldCheck className="w-3 h-3 text-gray-400" /><b>{o.target.replace(/_/g, ' ')}</b></>}
          {o.reason && <span className="text-gray-400 truncate">— {o.reason}</span>}
          <span className="flex-1" />
          <button type="button" onClick={() => remove(o.id)} className="text-gray-400 hover:text-red-500"><Trash2 className="w-3 h-3" /></button>
        </div>
      ))}
      {!adding ? (
        <button type="button" onClick={() => setAdding(true)}
          className="flex items-center gap-1 text-[11px] font-semibold text-indigo-500 hover:text-indigo-400">
          <Plus className="w-3 h-3" /> Add override
        </button>
      ) : (
        <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-2 space-y-1.5 relative">
          <div className="flex items-center gap-1.5 flex-wrap">
            <select value={targetType} onChange={(e) => { setTargetType(e.target.value); setTarget(''); }}
              className="text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1.5 py-1">
              <option value="user">User</option>
              <option value="group">Group</option>
            </select>
            {targetType === 'user' ? (
              <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="username or id"
                className="text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-2 py-1 flex-1 min-w-[120px]" />
            ) : (
              <select value={target} onChange={(e) => setTarget(e.target.value)}
                className="text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1.5 py-1 flex-1">
                <option value="">pick a group…</option>
                {groups.map((g) => <option key={g} value={g}>{g.replace(/_/g, ' ')}</option>)}
              </select>
            )}
            <select value={effect} onChange={(e) => setEffect(e.target.value)}
              className="text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1.5 py-1">
              <option value="allow">Allow</option>
              <option value="deny">Deny</option>
            </select>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="reason (optional)"
              className="text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-2 py-1 flex-1 min-w-[100px]" />
            <button type="button" onClick={add} disabled={busy}
              className="px-2 py-1 rounded bg-indigo-500 text-white text-[11px] font-bold disabled:opacity-50">
              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Save'}
            </button>
            <button type="button" onClick={() => setAdding(false)} className="text-gray-400 hover:text-gray-600"><X className="w-3.5 h-3.5" /></button>
          </div>
          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {suggestions.map((u) => (
                <button key={u.id} type="button" onClick={() => setTarget(u.username)}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 hover:bg-indigo-100 dark:hover:bg-indigo-900/40">
                  {u.username}{u.is_beta_tester ? ' β' : ''}{u.is_admin ? ' ⚑' : ''}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** Premium quick-setup popover fields for one flag. */
const PremiumSetup = ({ flag, tiers, onChanged }) => {
  const [busy, setBusy] = useState(false);
  const save = async (patch) => {
    setBusy(true);
    try {
      await api.put(`/features/admin/feature/${encodeURIComponent(flag.feature_key)}`, patch);
      changed();
      onChanged();
    } catch { /* ignore */ }
    setBusy(false);
  };
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <label className="flex items-center gap-1 text-[11px] text-gray-600 dark:text-gray-300 cursor-pointer">
        <input type="checkbox" checked={flag.is_premium === true} disabled={busy}
          onChange={(e) => save(e.target.checked
            ? { is_premium: true, state: flag.state === 'live' ? 'premium' : flag.state, min_tier: 'premium' }
            : { is_premium: false, state: flag.state === 'premium' ? 'live' : flag.state, min_tier: 'guest' })}
          className="w-3.5 h-3.5" />
        <Crown className="w-3 h-3 text-yellow-500" /> Premium
      </label>
      {flag.is_premium && (
        <select value={flag.min_tier || 'premium'} disabled={busy}
          onChange={(e) => save({ min_tier: e.target.value })}
          className="text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1.5 py-1">
          {tiers.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      )}
    </div>
  );
};

/**
 * FeatureFlagsView — the Flags management tab inside the Feature Wiki panel.
 * Table of every flag: lifecycle state, premium setup, tier, per-user/group
 * overrides, plus registry sync and tier limits.
 */
const FeatureFlagsView = ({ focusKey, onFocusHandled }) => {
  const [flags, setFlags] = useState([]);
  const [meta, setMeta] = useState({ states: STATE_ORDER, groups: [], tiers: ['guest', 'free', 'premium'] });
  const [limits, setLimits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState('all');
  const [open, setOpen] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newFlag, setNewFlag] = useState({ key: '', name: '', category: 'core', state: 'live' });

  const load = useCallback(async () => {
    try {
      const [f, l] = await Promise.all([
        api.get('/features/admin/all'),
        api.get('/features/admin/limits').catch(() => ({ data: { limits: [] } })),
      ]);
      setFlags(f.data.features || []);
      setMeta((m) => ({ ...m, ...(f.data.meta || {}) }));
      setLimits(l.data.limits || []);
    } catch { /* keep stale */ }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // A wiki entry's "Manage overrides →" focuses its flag row.
  useEffect(() => {
    if (focusKey) { setOpen(focusKey); onFocusHandled?.(); }
  }, [focusKey, onFocusHandled]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return flags.filter((f) => {
      if (stateFilter !== 'all' && (f.state || 'live') !== stateFilter) return false;
      if (!q) return true;
      return [f.feature_key, f.feature_name, f.description, f.category, f.wiki_key]
        .filter(Boolean).join(' ').toLowerCase().includes(q);
    });
  }, [flags, query, stateFilter]);

  const counts = useMemo(() => {
    const c = {};
    for (const f of flags) { const s = f.state || 'live'; c[s] = (c[s] || 0) + 1; }
    return c;
  }, [flags]);

  const sync = async () => {
    setSyncing(true);
    try {
      const { data } = await api.post('/features/admin/sync-wiki');
      await load();
      alert(`Synced: ${data.created} created, ${data.linked} linked (${data.total} registry entries)`);
    } catch { /* ignore */ }
    setSyncing(false);
  };

  const create = async () => {
    if (!newFlag.key.trim() || !newFlag.name.trim()) return;
    try {
      await api.post('/features/admin/feature', {
        key: newFlag.key.trim(), name: newFlag.name.trim(),
        category: newFlag.category, state: newFlag.state,
      });
      setNewFlag({ key: '', name: '', category: 'core', state: 'live' });
      setCreating(false);
      changed();
      load();
    } catch (e) { alert(e.response?.data?.error || 'Failed to create flag'); }
  };

  const updateLimit = async (limit, value) => {
    try {
      await api.put(`/features/admin/limit/${limit.id}`, { limit_value: parseInt(value, 10) });
      changed();
    } catch { /* ignore */ }
  };

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search flags…"
            className="w-full pl-8 pr-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40" />
        </div>
        <button type="button" onClick={sync} disabled={syncing}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-500 text-white disabled:opacity-50"
          title="Create flag rows for every wiki entry">
          {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Sync wiki
        </button>
        <button type="button" onClick={() => setCreating((v) => !v)}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
          <Plus className="w-3.5 h-3.5" /> New flag
        </button>
      </div>

      {/* State filter chips */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <button type="button" onClick={() => setStateFilter('all')}
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${stateFilter === 'all' ? 'bg-indigo-500 text-white border-indigo-500' : 'border-gray-200 dark:border-gray-700 text-gray-500'}`}>
          All ({flags.length})
        </button>
        {STATE_ORDER.map((s) => (
          <button key={s} type="button" onClick={() => setStateFilter(stateFilter === s ? 'all' : s)}
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${stateFilter === s ? 'bg-indigo-500 text-white border-indigo-500' : 'border-gray-200 dark:border-gray-700 text-gray-500'}`}>
            {STATE_STYLE[s].label} ({counts[s] || 0})
          </button>
        ))}
      </div>

      {/* Create form */}
      {creating && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-900/20 p-3 flex items-center gap-2 flex-wrap">
          <input value={newFlag.key} onChange={(e) => setNewFlag((v) => ({ ...v, key: e.target.value }))}
            placeholder="feature_key" className="text-[11px] font-mono rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-2 py-1.5" />
          <input value={newFlag.name} onChange={(e) => setNewFlag((v) => ({ ...v, name: e.target.value }))}
            placeholder="Display name" className="text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-2 py-1.5 flex-1 min-w-[120px]" />
          <select value={newFlag.state} onChange={(e) => setNewFlag((v) => ({ ...v, state: e.target.value }))}
            className="text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1.5 py-1.5">
            {STATE_ORDER.map((s) => <option key={s} value={s}>{STATE_STYLE[s].label}</option>)}
          </select>
          <button type="button" onClick={create} className="px-2.5 py-1.5 rounded bg-indigo-500 text-white text-[11px] font-bold">Create</button>
          <button type="button" onClick={() => setCreating(false)} className="text-gray-400"><X className="w-4 h-4" /></button>
        </div>
      )}

      {loading && <div className="text-center py-6 text-xs text-gray-400"><Loader2 className="w-4 h-4 animate-spin inline mr-1" />Loading flags…</div>}

      {/* Flag rows */}
      <div className="space-y-1.5">
        {filtered.map((f) => {
          const isOpen = open === f.feature_key;
          const st = STATE_STYLE[f.state || 'live'] || STATE_STYLE.live;
          const StIcon = st.Icon;
          return (
            <div key={f.feature_key} className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden">
              <button type="button" onClick={() => setOpen(isOpen ? null : f.feature_key)}
                className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors">
                <StIcon className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                <span className="text-xs font-semibold text-gray-800 dark:text-gray-100 truncate">{f.feature_name}</span>
                <code className="text-[10px] text-gray-400 hidden sm:inline">{f.feature_key}</code>
                {f.is_premium && <Crown className="w-3 h-3 text-yellow-500 shrink-0" />}
                <span className="flex-1" />
                <Chip cls={st.cls}>{st.label}</Chip>
                {(f.overrides?.length || 0) > 0 && <Chip cls="bg-indigo-500/15 text-indigo-500">{f.overrides.length} ovr</Chip>}
                <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.15 }} className="overflow-hidden">
                    <div className="px-3 pb-3 pt-1 space-y-2 border-t border-gray-100 dark:border-gray-700">
                      {f.description && <p className="text-[11px] text-gray-500 dark:text-gray-400 pt-1.5">{f.description}</p>}
                      <div className="flex items-center gap-3 flex-wrap">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-gray-400">
                          <span>State</span> <StateSelect flag={f} onSaved={load} />
                        </div>
                        <PremiumSetup flag={f} tiers={meta.tiers} onChanged={load} />
                        <div className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400">
                          <span>Min tier</span>
                          <select defaultValue={f.min_tier || 'guest'}
                            onChange={async (e) => {
                              await api.put(`/features/admin/feature/${encodeURIComponent(f.feature_key)}`, { min_tier: e.target.value }).catch(() => {});
                              changed(); load();
                            }}
                            className="text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1.5 py-1">
                            {meta.tiers.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                        </div>
                        <span className="flex items-center gap-1 text-[10px] text-gray-400">
                          <ToggleRight className="w-3 h-3" /> cat: {f.category}{f.wiki_key ? ` · wiki: ${f.wiki_key}` : ''}
                        </span>
                      </div>
                      <OverridesPanel flag={f} groups={meta.groups} onChanged={load} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {/* Tier limits */}
      {limits.length > 0 && (
        <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-3">
          <div className="text-[10px] font-bold uppercase text-gray-400 mb-2 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Tier limits
          </div>
          <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
            {limits.map((l) => (
              <div key={l.id} className="flex items-center gap-1.5 text-[11px]">
                <Chip cls="bg-gray-500/15 text-gray-500 dark:text-gray-400">{l.tier_name}</Chip>
                <span className="text-gray-600 dark:text-gray-300 truncate flex-1" title={l.description}>{l.limit_key}</span>
                <input type="number" defaultValue={l.limit_value}
                  onBlur={(e) => { if (String(l.limit_value) !== e.target.value) updateLimit(l, e.target.value); }}
                  className="w-16 text-[11px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1.5 py-0.5 text-right" />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default FeatureFlagsView;
