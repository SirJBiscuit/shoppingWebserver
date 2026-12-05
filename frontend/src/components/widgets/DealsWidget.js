import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Tag, MapPin, RefreshCw, ChevronDown, ChevronUp, Newspaper, Sparkles, ExternalLink, Plus, Check, Search, AlertTriangle, CalendarDays } from 'lucide-react';
import api from '../../services/api';
import useWidgetSettings from '../../widgets/useWidgetSettings';
import WidgetSettingsButton from './WidgetSettingsButton';
import { trackWidget, track } from '../../services/learning';
import { useAuth } from '../../context/AuthContext';

// ============================================================================
// Deals & Weekly Ads widget — personalized local deals ranked by usage
// learning. /api/deals/for-you boosts stores + categories the user actually
// looks at; region prefs (state/city) scope the pool. Every view/expand/click
// feeds deal.view back into learning, which is what makes the ranking smarter.
//
// When the active shopping list names a store that has a live flyer, the
// real weekly ad renders inline (dates, item rows, prices) with quick-add
// buttons straight into the list. Thin or malformed ad data is gated and
// flagged — no fake/empty ads reach the user.
// ============================================================================

const money = (v) => (v == null ? null : `$${Number(v).toFixed(2)}`);
const fmtDay = (d) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

// Fuzzy store-name match — shopping_lists stores a free-text store_name, so
// "Kroger on Main" should match store_locations chain "Kroger"/name "Kroger #123".
const normStore = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const storeMatches = (flyer, listStoreName) => {
  const want = normStore(listStoreName);
  if (!want) return false;
  return [flyer.store_name, flyer.chain].filter(Boolean).some((cand) => {
    const c = normStore(cand);
    return c && (c === want || c.includes(want) || want.includes(c));
  });
};

// scraped_data -> clean ad rows. Bad-data filter: names 3-120 chars with
// letters, price 0 < p < 9999 (or absent), dedupe by name, cap 300.
const parseAdItems = (raw) => {
  const arr = Array.isArray(raw) ? raw : (raw?.items || []);
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  return arr.map((it) => ({
    name: String(it?.name || it?.item_name || it?.title || '').trim(),
    price: it?.price ?? it?.sale_price ?? null,
    category: it?.category || null,
  })).filter((it) => {
    if (it.name.length < 3 || it.name.length > 120 || !/[a-zA-Z]/.test(it.name)) return false;
    const key = it.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    if (it.price != null) {
      const p = parseFloat(it.price);
      if (Number.isNaN(p) || p <= 0 || p > 9999) it.price = null;
      else it.price = p;
    }
    return true;
  }).slice(0, 300);
};

const DealsWidget = ({ listStoreName, listItemNames, onQuickAdd }) => {
  const { values, setSetting } = useWidgetSettings('deals');
  const { user } = useAuth();
  const canDiagnose = !!(user?.is_admin || user?.is_beta_tester);
  const [deals, setDeals] = useState([]);
  const [flyers, setFlyers] = useState([]);
  const [learnedBoost, setLearnedBoost] = useState(false);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);
  const [adsOpen, setAdsOpen] = useState(false);
  const [adsError, setAdsError] = useState(null);
  const [adOpen, setAdOpen] = useState(true);
  const [adQuery, setAdQuery] = useState('');
  const [addedNames, setAddedNames] = useState(() => new Set());
  const [setupState, setSetupState] = useState('');
  const [setupCity, setSetupCity] = useState('');
  const [prefsReady, setPrefsReady] = useState(false);
  const viewed = useRef(new Set());
  const lastSynced = useRef(null);

  // Widget settings and user_deals_prefs are two stores for the same
  // thing — the backend filters /for-you + /weekly-ads off the prefs row.
  // Seed the widget's state/city from prefs on mount, then push widget
  // edits back to prefs (debounced, merge-safe so store_ids survive).
  useEffect(() => {
    let alive = true;
    api.get('/deals/preferences').then(({ data }) => {
      if (!alive) return;
      if (!values.state && data.state) setSetting('state', data.state);
      if (!values.city && data.city) setSetting('city', data.city);
      lastSynced.current = `${data.state || ''}|${data.city || ''}`;
      setPrefsReady(true);
    }).catch(() => { setPrefsReady(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!prefsReady) return undefined;
    const sig = `${values.state || ''}|${values.city || ''}`;
    if (sig === lastSynced.current) return undefined;
    const t = setTimeout(() => {
      lastSynced.current = sig;
      api.get('/deals/preferences').then(({ data }) => api.put('/deals/preferences', {
        region: data.region || null,
        state: values.state || '',
        city: values.city || '',
        storeIds: data.store_ids || [],
      })).catch(() => {});
    }, 700);
    return () => clearTimeout(t);
  }, [values.state, values.city, prefsReady]);

  const load = useCallback(async () => {
    setLoading(true);
    setAdsError(null);
    try {
      const params = {};
      if (values.state) params.state = values.state;
      if (values.city) params.city = values.city;
      const [fy, ads] = await Promise.all([
        api.get('/deals/for-you', { params }).catch(() => ({ data: { deals: [] } })),
        values.showAds === false ? Promise.resolve({ data: { flyers: [] } })
          : api.get('/deals/weekly-ads', { params }).catch((e) => {
            setAdsError(e.response?.data?.error || 'Weekly ads failed to load');
            return { data: { flyers: [] } };
          }),
      ]);
      setDeals((fy.data.deals || []).slice(0, Number(values.maxDeals) || 12));
      setFlyers(ads.data.flyers || []);
      setLearnedBoost(!!fy.data.learnedBoost);
    } finally {
      setLoading(false);
    }
  }, [values.state, values.city, values.showAds, values.maxDeals]);

  useEffect(() => { load(); }, [load]);

  // The store's own weekly ad — fuzzy name match against the list's store,
  // gated on data quality + enough items (setting) so thin/partial data
  // never presents as a real ad.
  const minItems = Number(values.minItems) || 3;
  const matchedFlyer = useMemo(
    () => flyers.find((f) => storeMatches(f, listStoreName)) || null,
    [flyers, listStoreName]
  );
  const otherFlyers = useMemo(
    () => flyers.filter((f) => f !== matchedFlyer),
    [flyers, matchedFlyer]
  );
  // No store match → still show an ad: the first region flyer renders in
  // the ad slot labeled "near you" instead of hiding behind a toggle.
  const displayFlyer = matchedFlyer || otherFlyers[0] || null;
  const adItems = useMemo(
    () => (displayFlyer ? parseAdItems(displayFlyer.scraped_data) : []),
    [displayFlyer]
  );
  const adThin = displayFlyer && adItems.length < minItems;
  const adGood = displayFlyer && !adThin;
  const moreFlyers = useMemo(
    () => (matchedFlyer ? otherFlyers : otherFlyers.slice(1)),
    [matchedFlyer, otherFlyers]
  );
  const listNames = useMemo(
    () => new Set((listItemNames || []).map((n) => normStore(n))),
    [listItemNames]
  );
  const visibleAdItems = useMemo(() => {
    const q = normStore(adQuery);
    return q ? adItems.filter((it) => normStore(it.name).includes(q)) : adItems;
  }, [adItems, adQuery]);

  useEffect(() => { setAdOpen(values.autoExpandAd !== false); }, [values.autoExpandAd]);

  // Track the auto-shown ad as an impression once per flyer.
  const adViewed = useRef(null);
  useEffect(() => {
    if (adGood && adViewed.current !== displayFlyer.id) {
      adViewed.current = displayFlyer.id;
      track('deal.view', { id: `flyer-${displayFlyer.id}`, store: displayFlyer.store_name, auto: true });
    }
  }, [adGood, displayFlyer]);

  const quickAdd = (it) => {
    if (!onQuickAdd) return;
    onQuickAdd({ name: it.name, price: it.price, category: it.category });
    setAddedNames((s) => new Set(s).add(normStore(it.name)));
    track('deal.ad_add', { store: displayFlyer?.store_name, item: it.name, price: it.price });
  };

  // Impression tracking — a deal contributes to learning once per mount.
  const markView = (deal) => {
    if (viewed.current.has(deal.id)) return;
    viewed.current.add(deal.id);
    track('deal.view', { id: deal.id, store: deal.store_name, category: deal.category });
  };

  const onExpand = (deal) => {
    setExpanded(expanded === deal.id ? null : deal.id);
    markView(deal);
    trackWidget('deals', 'expand');
  };

  return (
    <div className="mb-6 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm p-4">
      <div className="flex items-center gap-2 mb-3">
        <Tag className="w-4 h-4 text-emerald-500" />
        <h3 className="text-sm font-bold text-gray-900 dark:text-white">Deals for you</h3>
        {learnedBoost && (
          <span className="flex items-center gap-1 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-violet-100 text-violet-600 dark:bg-violet-900/30 dark:text-violet-300" title="Ranked by your learned store/category interest">
            <Sparkles className="w-3 h-3" /> learned
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <button type="button" onClick={load} className="p-1 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400" title="Refresh deals">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <WidgetSettingsButton widgetId="deals" fields={['state', 'city', 'maxDeals', 'showAds', 'minItems', 'autoExpandAd', 'adSearch']} />
        </div>
      </div>

      {(values.state || values.city) && (
        <div className="flex items-center gap-1 text-[10px] text-gray-400 mb-2">
          <MapPin className="w-3 h-3" /> {[values.city, values.state].filter(Boolean).join(', ')}
        </div>
      )}

      {/* First-run setup — no region saved anywhere yet. Saving writes the
          widget settings AND user_deals_prefs so both endpoints scope. */}
      {prefsReady && !values.state && !values.city && (
        <div className="mb-3 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-900/10 p-3">
          <div className="text-xs font-semibold text-gray-800 dark:text-gray-100 mb-1">Where do you shop?</div>
          <div className="text-[10px] text-gray-500 dark:text-gray-400 mb-2">Set your state (and city) so deals and weekly ads are local to you.</div>
          <div className="flex gap-1.5">
            <input
              type="text" value={setupCity} onChange={(e) => setSetupCity(e.target.value)}
              placeholder="City" maxLength={60}
              className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 focus:border-emerald-500 focus:outline-none"
            />
            <input
              type="text" value={setupState} onChange={(e) => setSetupState(e.target.value.toUpperCase().slice(0, 2))}
              placeholder="ST" maxLength={2}
              className="w-12 px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 text-center uppercase focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={!setupState.trim()}
              onClick={() => {
                setSetting('state', setupState.trim());
                setSetting('city', setupCity.trim());
                trackWidget('deals', 'setup.save', { hasCity: !!setupCity.trim() });
              }}
              className="px-3 py-1.5 rounded-full text-xs font-semibold text-white bg-gradient-to-r from-emerald-500 to-teal-600 shadow-sm disabled:opacity-40 hover:scale-105 active:scale-95 transition-transform"
            >Save</button>
          </div>
        </div>
      )}

      {/* ============ Your store's weekly ad — auto-shown when the shopping
          list's store has a live flyer with enough real item data ============ */}
      {displayFlyer && (
        <div className="mb-3 rounded-lg border border-violet-200 dark:border-violet-800/60 bg-violet-50/50 dark:bg-violet-900/10 overflow-hidden">
          <button type="button" onClick={() => { setAdOpen((o) => !o); trackWidget('deals', 'ad.toggle'); }}
            className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-violet-100/60 dark:hover:bg-violet-900/20 transition">
            <Newspaper className="w-4 h-4 text-violet-500 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold text-gray-900 dark:text-white truncate">
                {displayFlyer.store_name} weekly ad
              </div>
              <div className="text-[10px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
                <CalendarDays className="w-3 h-3" />
                {fmtDay(displayFlyer.week_start)} – {fmtDay(displayFlyer.week_end)}
                {adGood && <span>· {adItems.length} items</span>}
              </div>
            </div>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold uppercase shrink-0">{matchedFlyer ? 'your store' : 'near you'}</span>
            {adThin && (
              <span className="flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold shrink-0" title={`Only ${adItems.length} usable items (min ${minItems}) — ad data looks incomplete`}>
                <AlertTriangle className="w-3 h-3" /> partial
              </span>
            )}
            {adOpen ? <ChevronUp className="w-3.5 h-3.5 text-gray-400 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />}
          </button>

          {adOpen && (
            <div className="px-3 pb-2.5 border-t border-violet-200/70 dark:border-violet-800/40">
              {canDiagnose && (
                <div className="text-[9px] text-violet-400/80 font-mono py-1">
                  flyer#{displayFlyer.id} · {adItems.length}/{displayFlyer.item_count} items · {displayFlyer.data_quality} · {displayFlyer.live_deals} live deals{displayFlyer.city ? ` · ${displayFlyer.city}, ${displayFlyer.state}` : ''}
                </div>
              )}
              {displayFlyer.data_quality !== 'ok' && (
                <div className="flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 py-1">
                  <AlertTriangle className="w-3 h-3" /> This ad's data looks {displayFlyer.data_quality} — items may be missing.
                </div>
              )}
              {adThin ? (
                <div className="text-[10px] text-gray-400 py-1.5">
                  Ad data is too thin to show ({adItems.length}/{minItems} items){canDiagnose ? ' — check Flyers tab in Stores admin' : ''}.
                </div>
              ) : (
                <>
                  {values.adSearch !== false && adItems.length > 8 && (
                    <div className="relative my-1.5">
                      <Search className="w-3 h-3 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2" />
                      <input value={adQuery} onChange={(e) => setAdQuery(e.target.value)}
                        placeholder="Search this ad…"
                        className="w-full pl-6 pr-2 py-1 text-[11px] rounded-md border border-violet-200 dark:border-violet-700 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 placeholder-gray-400" />
                    </div>
                  )}
                  <div className="max-h-48 overflow-y-auto scrollbar-3d space-y-0.5 pt-1">
                    {visibleAdItems.map((it) => {
                      const onList = listNames.has(normStore(it.name));
                      const added = addedNames.has(normStore(it.name));
                      return (
                        <div key={it.name.toLowerCase()} className={`flex items-center gap-2 px-1.5 py-1 rounded ${onList ? 'opacity-50' : 'hover:bg-violet-100/60 dark:hover:bg-violet-900/20'}`}>
                          <span className="flex-1 min-w-0 text-[11px] text-gray-700 dark:text-gray-300 truncate">
                            {it.name}
                            {onList && <span className="ml-1 text-[9px] text-gray-400">(on list)</span>}
                          </span>
                          {it.price != null && <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-300 shrink-0">{money(it.price)}</span>}
                          {onQuickAdd && (
                            <button type="button" disabled={added || onList} onClick={() => quickAdd(it)}
                              className={`p-0.5 rounded shrink-0 ${added || onList ? 'text-emerald-500' : 'text-violet-500 hover:bg-violet-500/15'}`}
                              title={added ? 'Added' : onList ? 'Already on your list' : `Add ${it.name} to your list`}>
                              {added || onList ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {adQuery && !visibleAdItems.length && (
                      <div className="text-[10px] text-gray-400 text-center py-2">No ad items match "{adQuery}"</div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {adsError && (
        <div className="flex items-center gap-1.5 text-[10px] text-red-500 mb-2">
          <AlertTriangle className="w-3 h-3" /> {adsError}
        </div>
      )}

      {loading && !deals.length ? (
        <div className="text-xs text-gray-400 py-4 text-center">Loading deals…</div>
      ) : !deals.length ? (
        <div className="text-xs text-gray-400 py-4 text-center">
          No deals in your region yet.{!values.state && ' Set your state in the widget settings.'}
        </div>
      ) : (
        <div className="space-y-1 max-h-64 overflow-y-auto scrollbar-3d -mx-1 px-1">
          {deals.map((d) => {
            const open = expanded === d.id;
            return (
              <div key={d.id} className="rounded-lg border border-gray-100 dark:border-gray-700/60 overflow-hidden">
                <button type="button" onClick={() => onExpand(d)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-gray-50 dark:hover:bg-gray-700/40 transition">
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">{d.item_name}</div>
                    <div className="text-[10px] text-gray-400 truncate">{d.store_name}{d.city ? ` · ${d.city}` : ''}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold text-emerald-600 dark:text-emerald-300">{money(d.sale_price)}</div>
                    {d.original_price && <div className="text-[9px] text-gray-400 line-through">{money(d.original_price)}</div>}
                  </div>
                  {open ? <ChevronUp className="w-3.5 h-3.5 text-gray-400 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />}
                </button>
                {open && (
                  <div className="px-2.5 pb-2 pt-1 border-t border-gray-100 dark:border-gray-700/60 text-[11px] text-gray-500 dark:text-gray-400">
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                      {d.category && <span>Category: {d.category}</span>}
                      {d.unit && <span>Unit: {d.unit}</span>}
                      {d.savings && <span className="text-emerald-600 dark:text-emerald-300 font-semibold">Save {money(d.savings)}</span>}
                      {d.valid_until && <span>Ends {new Date(d.valid_until).toLocaleDateString()}</span>}
                      {d.learned && <span className="text-violet-500 font-semibold">matched your interest</span>}
                    </div>
                    {d.description && <div className="mt-1">{d.description}</div>}
                    <button type="button" onClick={() => { track('deal.click', { id: d.id, store: d.store_name }); }}
                      className="mt-1.5 flex items-center gap-1 text-primary-600 dark:text-primary-400 font-semibold">
                      <ExternalLink className="w-3 h-3" /> View at store
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {moreFlyers.length > 0 && (
        <div className="mt-3 pt-2 border-t border-gray-100 dark:border-gray-700">
          <button type="button" onClick={() => { setAdsOpen((o) => !o); trackWidget('deals', 'ads.toggle'); }}
            className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
            <Newspaper className="w-3.5 h-3.5" />
            {matchedFlyer ? 'Other weekly ads' : "This week's ads"} ({moreFlyers.length})
            {adsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          {adsOpen && (
            <div className="mt-1.5 space-y-1 max-h-32 overflow-y-auto scrollbar-3d">
              {moreFlyers.map((f) => (
                <div key={f.id} className="flex items-center gap-2 text-[11px] px-1.5 py-1 rounded hover:bg-gray-50 dark:hover:bg-gray-700/40">
                  <span className="flex-1 truncate text-gray-700 dark:text-gray-300">
                    {f.store_name}
                    {f.data_quality !== 'ok' && (
                      <AlertTriangle className="w-3 h-3 text-amber-500 inline ml-1" aria-label={`ad data ${f.data_quality}`} />
                    )}
                  </span>
                  <span className="text-[10px] text-gray-400">
                    {f.item_count > 0 ? `${f.item_count} items` : `${f.live_deals || 0} deals`} · thru {fmtDay(f.week_end)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {!matchedFlyer && listStoreName && displayFlyer && (
        <div className="mt-2 text-[10px] text-gray-400 italic">
          No ad for {listStoreName} this week — showing {displayFlyer.store_name} instead.
        </div>
      )}
    </div>
  );
};

export default DealsWidget;
