import { useCallback, useEffect, useRef, useState } from 'react';
import { Tag, MapPin, RefreshCw, ChevronDown, ChevronUp, Newspaper, Sparkles, ExternalLink } from 'lucide-react';
import api from '../../services/api';
import useWidgetSettings from '../../widgets/useWidgetSettings';
import WidgetSettingsButton from './WidgetSettingsButton';
import { trackWidget, track } from '../../services/learning';

// ============================================================================
// Deals & Weekly Ads widget — personalized local deals ranked by usage
// learning. /api/deals/for-you boosts stores + categories the user actually
// looks at; region prefs (state/city) scope the pool. Every view/expand/click
// feeds deal.view back into learning, which is what makes the ranking smarter.
// ============================================================================

const money = (v) => (v == null ? null : `$${Number(v).toFixed(2)}`);

const DealsWidget = () => {
  const { values } = useWidgetSettings('deals');
  const [deals, setDeals] = useState([]);
  const [flyers, setFlyers] = useState([]);
  const [learnedBoost, setLearnedBoost] = useState(false);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);
  const [adsOpen, setAdsOpen] = useState(false);
  const viewed = useRef(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (values.state) params.state = values.state;
      const [fy, ads] = await Promise.all([
        api.get('/deals/for-you', { params }).catch(() => ({ data: { deals: [] } })),
        values.showAds === false ? Promise.resolve({ data: { flyers: [] } })
          : api.get('/deals/weekly-ads').catch(() => ({ data: { flyers: [] } })),
      ]);
      setDeals((fy.data.deals || []).slice(0, Number(values.maxDeals) || 12));
      setFlyers(ads.data.flyers || []);
      setLearnedBoost(!!fy.data.learnedBoost);
    } finally {
      setLoading(false);
    }
  }, [values.state, values.showAds, values.maxDeals]);

  useEffect(() => { load(); }, [load]);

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
          <WidgetSettingsButton widgetId="deals" fields={['state', 'city', 'maxDeals', 'showAds']} />
        </div>
      </div>

      {(values.state || values.city) && (
        <div className="flex items-center gap-1 text-[10px] text-gray-400 mb-2">
          <MapPin className="w-3 h-3" /> {[values.city, values.state].filter(Boolean).join(', ')}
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

      {flyers.length > 0 && (
        <div className="mt-3 pt-2 border-t border-gray-100 dark:border-gray-700">
          <button type="button" onClick={() => { setAdsOpen((o) => !o); trackWidget('deals', 'ads.toggle'); }}
            className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
            <Newspaper className="w-3.5 h-3.5" />
            This week's ads ({flyers.length})
            {adsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          {adsOpen && (
            <div className="mt-1.5 space-y-1 max-h-32 overflow-y-auto scrollbar-3d">
              {flyers.map((f) => (
                <div key={f.id} className="flex items-center gap-2 text-[11px] px-1.5 py-1 rounded hover:bg-gray-50 dark:hover:bg-gray-700/40">
                  <span className="flex-1 truncate text-gray-700 dark:text-gray-300">{f.store_name}</span>
                  <span className="text-[10px] text-gray-400">{f.live_deals || 0} deals · thru {new Date(f.week_end).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DealsWidget;
