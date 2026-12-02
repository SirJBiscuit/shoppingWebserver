import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, ChevronDown, Copy, Check, BookOpen, Layers, Sparkles, Tag, FlaskConical, BarChart3, Wrench, Flag } from 'lucide-react';
import { WIKI_CATEGORIES, FEATURE_WIKI } from './featureWiki';
import FeatureFlagsView, { FlagCard } from './FeatureFlagsView';
import api from '../../services/api';

const CAT_ICONS = {
  'Core app': Layers,
  'Personalization': Sparkles,
  'Deals & ads': Tag,
  'Beta program': FlaskConical,
  'Usage learning': BarChart3,
  'Admin tools': Wrench,
};

const entryText = (f) =>
  `${f.title}\n${'='.repeat(f.title.length)}\n\n${f.what}\n\nHow it works:\n${f.how.map((h) => `  - ${h}`).join('\n')}${f.tips.length ? `\n\nAdmin tips:\n${f.tips.map((t) => `  - ${t}`).join('\n')}` : ''}`;

const Card = ({ children, className = '' }) => (
  <div className={`bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-3 ${className}`}>{children}</div>
);

/**
 * FeatureWikiPanel — browsable, searchable encyclopedia of every app
 * feature with live flag state inline. Two tabs: Docs (the encyclopedia,
 * each entry showing its flag card) and Flags (full flag management —
 * states, premium setup, per-user/group overrides, tier limits).
 */
const FeatureWikiPanel = () => {
  const [tab, setTab] = useState('docs');
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('all');
  const [open, setOpen] = useState(null);
  const [copied, setCopied] = useState(null);
  const [flags, setFlags] = useState([]);
  const [focusKey, setFocusKey] = useState(null);

  const loadFlags = useCallback(async () => {
    try {
      const { data } = await api.get('/features/admin/all');
      setFlags(data.features || []);
    } catch { /* wiki still works without flags */ }
  }, []);

  useEffect(() => { loadFlags(); }, [loadFlags]);

  // wiki entry id → flag row (auto-synced by the backend registry)
  const byWiki = useMemo(() => {
    const m = {};
    for (const f of flags) { if (f.wiki_key) m[f.wiki_key] = f; }
    return m;
  }, [flags]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FEATURE_WIKI.filter((f) => {
      if (cat !== 'all' && f.cat !== cat) return false;
      if (!q) return true;
      return [f.title, f.what, f.cat, ...f.how, ...f.tips].join(' ').toLowerCase().includes(q);
    });
  }, [query, cat]);

  const manageFlag = (flag) => {
    if (!flag) return;
    setFocusKey(flag.feature_key);
    setTab('flags');
  };

  const copy = async (f) => {
    try {
      await navigator.clipboard.writeText(entryText(f));
      setCopied(f.id);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* clipboard unavailable — ignore */ }
  };

  return (
    <div className="space-y-3">
      {/* Docs / Flags tab switcher */}
      <div className="flex items-center bg-gray-100 dark:bg-gray-800 rounded-full p-0.5 text-[10px] font-bold w-fit">
        {[{ id: 'docs', label: 'Docs', Icon: BookOpen }, { id: 'flags', label: `Flags (${flags.length})`, Icon: Flag }].map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)}
            className="relative flex items-center gap-1 px-3 py-1 rounded-full">
            {tab === t.id && (
              <motion.span layoutId="wiki-tab-pill" className="absolute inset-0 bg-indigo-500 rounded-full"
                transition={{ type: 'spring', damping: 26, stiffness: 320 }} />
            )}
            <t.Icon className={`relative z-10 w-3 h-3 ${tab === t.id ? 'text-white' : 'text-gray-500'}`} />
            <span className={`relative z-10 ${tab === t.id ? 'text-white' : 'text-gray-500'}`}>{t.label}</span>
          </button>
        ))}
      </div>

      {tab === 'flags' ? (
        <FeatureFlagsView focusKey={focusKey} onFocusHandled={() => setFocusKey(null)} />
      ) : (
        <>
          {/* Search + category filter */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search features, how they work, admin tips..."
                className="w-full pl-8 pr-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {['all', ...WIKI_CATEGORIES].map((c) => {
              const Icon = CAT_ICONS[c] || BookOpen;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCat(c)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border transition-colors ${
                    cat === c
                      ? 'bg-indigo-500 text-white border-indigo-500'
                      : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-indigo-400'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {c === 'all' ? `All (${FEATURE_WIKI.length})` : c}
                </button>
              );
            })}
          </div>

          {/* Entries */}
          {filtered.length === 0 && (
            <Card className="text-center py-6 text-xs text-gray-400">No features match "{query}".</Card>
          )}
          <div className="space-y-2">
            {filtered.map((f) => {
              const isOpen = open === f.id;
              const flag = byWiki[f.id];
              return (
                <Card key={f.id} className="p-0 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : f.id)}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors"
                  >
                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300 shrink-0">{f.cat}</span>
                    <span className="text-sm font-semibold text-gray-800 dark:text-gray-100 flex-1">{f.title}</span>
                    {flag && flag.state !== 'live' && (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                        {(flag.state || '').replace(/_/g, ' ')}
                      </span>
                    )}
                    <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.15 }}
                        className="overflow-hidden"
                      >
                        <div className="px-3 pb-3 pt-1 space-y-2 border-t border-gray-100 dark:border-gray-700">
                          <p className="text-xs text-gray-700 dark:text-gray-300 pt-2">{f.what}</p>
                          {f.how.length > 0 && (
                            <div>
                              <div className="text-[10px] font-bold uppercase text-gray-400 mb-1">How it works</div>
                              <ul className="space-y-1">
                                {f.how.map((h) => (
                                  <li key={h} className="text-[11px] text-gray-600 dark:text-gray-300 flex gap-1.5">
                                    <span className="text-indigo-400 shrink-0">•</span>{h}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {f.tips.length > 0 && (
                            <div>
                              <div className="text-[10px] font-bold uppercase text-amber-500 mb-1">Admin tips</div>
                              <ul className="space-y-1">
                                {f.tips.map((t) => (
                                  <li key={t} className="text-[11px] text-amber-700 dark:text-amber-300 flex gap-1.5">
                                    <span className="shrink-0">★</span>{t}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <FlagCard flag={flag} onSaved={loadFlags} onManage={() => manageFlag(flag)} />
                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={() => copy(f)}
                              className="flex items-center gap-1 text-[10px] font-semibold text-gray-400 hover:text-indigo-500 transition-colors"
                            >
                              {copied === f.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                              {copied === f.id ? 'Copied' : 'Copy as text — paste to explain to someone'}
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

export default FeatureWikiPanel;
