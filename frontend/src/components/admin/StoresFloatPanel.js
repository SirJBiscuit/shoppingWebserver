import { useState, useEffect, useCallback } from 'react';
import { Store, Search, Trash2, RefreshCw, MapPin, Heart, User, Newspaper, Plus, DownloadCloud, Radar, Check, X, ChevronDown, Sparkles } from 'lucide-react';
import AdminFloatShell from './AdminFloatShell';
import ConfirmModal from '../../limbo/modals/ConfirmModal';
import api from '../../services/api';

/**
 * StoresFloatPanel — the retired "Manage Stores" sidebar surface as a rail
 * panel: every store_location in the system, who owns it, who favorites
 * it, and removal for dead/duplicate entries. The Flyers tab is the manual
 * weekly-ad entry path — store_flyers rows feed /deals/weekly-ads and the
 * MDL training harvester (scraped_data items become vocabulary candidates).
 */
const StoresFloatPanel = ({ onClose }) => {
  const [stores, setStores] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [tab, setTab] = useState('stores');

  // Flyers tab
  const [flyers, setFlyers] = useState([]);
  const [flyerStats, setFlyerStats] = useState(null);
  const [flyerStore, setFlyerStore] = useState('');
  const [weekStart, setWeekStart] = useState('');
  const [weekEnd, setWeekEnd] = useState('');
  const [flyerUrl, setFlyerUrl] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [itemsText, setItemsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [flyerDelete, setFlyerDelete] = useState(null);
  const [scraping, setScraping] = useState(false);
  const [scrapeMsg, setScrapeMsg] = useState(null);
  // Auto-discovery review queue (store_flyer_candidates)
  const [candidates, setCandidates] = useState([]);
  const [discovering, setDiscovering] = useState(false);
  const [discoverMsg, setDiscoverMsg] = useState(null);
  // Per-item packet review — expanded candidate + unchecked item indexes
  const [expandedCand, setExpandedCand] = useState(null);
  const [excluded, setExcluded] = useState(() => new Set());
  const [approveMsg, setApproveMsg] = useState(null);
  const [expandedFlyer, setExpandedFlyer] = useState(null); // published flyer id
  const [rescanning, setRescanning] = useState(null); // flyer id being rescanned
  const [rescanMsg, setRescanMsg] = useState({}); // {flyerId: message}
  const [sanitizing, setSanitizing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { const { data } = await api.get('/stores/admin/all'); setStores(data.stores || []); }
    catch { setStores([]); }
    finally { setLoading(false); }
  }, []);

  const loadFlyers = useCallback(async () => {
    try {
      const { data } = await api.get('/stores/admin/flyers');
      setFlyers(data.flyers || []);
      setFlyerStats(data.stats || null);
    } catch { setFlyers([]); setFlyerStats(null); }
  }, []);

  const loadCandidates = useCallback(async () => {
    try { const { data } = await api.get('/stores/admin/flyers/candidates'); setCandidates(data.candidates || []); }
    catch { setCandidates([]); }
  }, []);

  useEffect(() => { load(); loadFlyers(); loadCandidates(); }, [load, loadFlyers, loadCandidates]);

  // Auto-discover: sweep all stores (skips ones with a pending candidate
  // or a live flyer this week), queue whatever it finds for review.
  const discover = async () => {
    setDiscovering(true); setDiscoverMsg(null);
    try {
      const { data } = await api.post('/stores/admin/flyers/discover');
      setDiscoverMsg(`Checked ${data.checked} stores — found ${data.found} ad${data.found === 1 ? '' : 's'}`);
      loadCandidates();
    } catch (e) {
      setDiscoverMsg(e.response?.data?.error || 'Discovery failed');
    } finally { setDiscovering(false); }
  };

  const candItems = (c) => (Array.isArray(c.items) ? c.items : (Array.isArray(c.items?.items) ? c.items.items : []));

  const review = async (c, verdict, keptItems) => {
    try {
      const { data } = await api.post(
        `/stores/admin/flyers/candidates/${c.id}/${verdict}`,
        keptItems ? { items: keptItems } : {}
      );
      if (verdict === 'approve') {
        setApproveMsg(`Published — teaching MDL ${data.taught?.items ?? 0} approved items`);
        setExpandedCand(null);
        loadFlyers();
      }
      loadCandidates();
    } catch (e) { alert(e.response?.data?.error || `${verdict} failed`); }
  };

  const toggleExpand = (c) => {
    setExpandedCand(expandedCand === c.id ? null : c.id);
    setExcluded(new Set());
  };
  const toggleItem = (i) => setExcluded((prev) => {
    const next = new Set(prev);
    next.has(i) ? next.delete(i) : next.add(i);
    return next;
  });

  const remove = async () => {
    try { await api.delete(`/stores/admin/${deleteTarget.id}`); load(); }
    catch (e) { alert(e.response?.data?.error || 'Delete failed'); }
    finally { setDeleteTarget(null); }
  };

  // Items textarea format: "Milk, 2.99" one per line (price optional)
  const parseItems = (text) => text.split('\n')
    .map((line) => line.trim()).filter(Boolean)
    .map((line) => {
      const m = line.match(/^(.*?)[,\-–—]\s*\$?\s*([\d.]+)\s*$/);
      return m ? { name: m[1].trim(), price: m[2] } : { name: line };
    });

  const saveFlyer = async () => {
    if (!flyerStore || !weekStart || !weekEnd) return;
    setSaving(true);
    try {
      await api.post(`/stores/${flyerStore}/flyers`, {
        week_start: weekStart, week_end: weekEnd,
        flyer_url: flyerUrl || null, pdf_url: pdfUrl || null,
        items: parseItems(itemsText),
      });
      setWeekStart(''); setWeekEnd(''); setFlyerUrl(''); setPdfUrl(''); setItemsText('');
      loadFlyers();
    } catch (e) { alert(e.response?.data?.error || 'Failed to save flyer'); }
    finally { setSaving(false); }
  };

  // Scrape: pull candidate sale items off the flyer page into the items
  // box for review — nothing saves until "Add weekly ad" is clicked.
  const scrape = async () => {
    if (!flyerUrl) return;
    setScraping(true); setScrapeMsg(null);
    try {
      const { data } = await api.post('/stores/admin/flyers/scrape', { url: flyerUrl });
      const items = data.items || [];
      setItemsText(items.map((it) => it.price != null ? `${it.name}, ${it.price}` : it.name).join('\n'));
      setScrapeMsg(items.length
        ? `${items.length} items pulled (${data.source}, ${(data.elapsedMs / 1000).toFixed(1)}s) — review below`
        : 'No sale items found on that page — try a different flyer URL');
    } catch (e) {
      setScrapeMsg(e.response?.data?.error || 'Scrape failed — check the URL');
    } finally { setScraping(false); }
  };

  // Per-flyer rescan — re-scrapes the source, diffs items, appends +
  // teaches whatever's new. The response message tells the admin exactly
  // what happened ("Found 12 new items" / "No new items").
  const rescanFlyer = async (f) => {
    setRescanning(f.id);
    try {
      const { data } = await api.post(`/stores/admin/flyers/${f.id}/rescan`);
      setRescanMsg((m) => ({ ...m, [f.id]: data.message }));
      if (data.added > 0) { loadFlyers(); setExpandedFlyer(f.id); }
    } catch (e) {
      setRescanMsg((m) => ({ ...m, [f.id]: e.response?.data?.error || 'Rescan failed' }));
    } finally { setRescanning(null); }
  };

  // One-click repair: re-clean every stored flyer + pending packet with the
  // hardened gate, and prune the junk they already taught MDL.
  const sanitizeAll = async () => {
    setSanitizing(true); setDiscoverMsg(null);
    try {
      const { data } = await api.post('/stores/admin/flyers/sanitize');
      const p = data.mdlPruned || {};
      setDiscoverMsg(
        `Cleaned: ${data.flyerItemsDropped} flyer rows dropped across ${data.flyersTouched} ads, ` +
        `${data.candidateItemsDropped} packet rows — MDL pruned ${p.products || 0} products, ` +
        `${p.categories || 0} category learnings, ${p.names || 0} names`
      );
      loadFlyers(); loadCandidates();
    } catch (e) {
      setDiscoverMsg(e.response?.data?.error || 'Sanitize failed');
    } finally { setSanitizing(false); }
  };

  const removeFlyer = async () => {
    try {
      await api.delete(`/stores/${flyerDelete.store_id}/flyers/${flyerDelete.id}`);
      loadFlyers();
    } catch (e) { alert(e.response?.data?.error || 'Delete failed'); }
    finally { setFlyerDelete(null); }
  };

  const filtered = stores.filter((s) => {
    if (!q) return true;
    const hay = `${s.name || ''} ${s.store_name || ''} ${s.chain || ''} ${s.address || ''} ${s.owner_name || ''}`.toLowerCase();
    return hay.includes(q.toLowerCase());
  });

  const chains = [...new Set(stores.map((s) => s.chain || s.store_chain).filter(Boolean))];

  return (
    <AdminFloatShell icon={Store} accent="violet" title="Store Admin" width={660} onClose={onClose} panelId="stores">
      <div className="flex items-center gap-1 px-3 pt-2 shrink-0">
        {[['stores', Store, 'Stores'], ['flyers', Newspaper, 'Flyers']].map(([k, Icon, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium ${
              tab === k ? 'bg-violet-500/15 text-violet-500' : 'text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}>
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>
      {tab === 'flyers' ? (
        <div className="p-3 space-y-2">
          {/* How much ad data exists — flyers / extracted items / stores + discovery */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {flyerStats && [`${flyerStats.flyers} flyers`, `${flyerStats.items} items`, `${flyerStats.stores} stores`].map((s) => (
              <span key={s} className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-500/10 text-violet-500 font-semibold">{s}</span>
            ))}
            {candidates.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold">
                {candidates.length} pending review
              </span>
            )}
            <button type="button" onClick={sanitizeAll} disabled={sanitizing}
              className="ml-auto flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-semibold hover:bg-amber-500/25 disabled:opacity-40 transition-colors"
              title="Re-clean all stored flyers + packets and prune junk they taught MDL">
              <Sparkles className={`w-3 h-3 ${sanitizing ? 'animate-pulse' : ''}`} />
              {sanitizing ? 'Cleaning…' : 'Clean data'}
            </button>
            <button type="button" onClick={discover} disabled={discovering}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-500 hover:bg-violet-600 text-white text-[10px] font-semibold disabled:opacity-40 transition-colors"
              title="Probe every store's weekly-ad page and queue finds for review">
              <Radar className={`w-3 h-3 ${discovering ? 'animate-spin' : ''}`} />
              {discovering ? 'Scanning…' : 'Discover ads'}
            </button>
          </div>
          {discoverMsg && <p className="text-[10px] text-violet-500">{discoverMsg}</p>}
          {approveMsg && <p className="text-[10px] text-emerald-500">{approveMsg}</p>}

          {/* Review queue — auto-discovered flyers awaiting approve/reject.
              Expand a packet to review items one-by-one: unchecked rows are
              dropped before publishing AND before MDL learns from them. */}
          {candidates.length > 0 && (
            <div className="space-y-1.5">
              {candidates.map((c) => {
                const items = candItems(c);
                const preview = items.slice(0, 3);
                const open = expandedCand === c.id;
                const keptCount = items.length - excluded.size;
                return (
                  <div key={c.id} className="bg-amber-500/5 border border-amber-500/20 rounded-lg px-3 py-2">
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => toggleExpand(c)}
                        className="flex-1 min-w-0 text-left">
                        <span className="text-xs font-semibold text-gray-800 dark:text-gray-100 block truncate">
                          {c.store_name || `Store #${c.store_id}`}
                          {c.chain && <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-500 font-medium">{c.chain}</span>}
                          <ChevronDown className={`inline w-3 h-3 ml-1 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                        </span>
                        <span className="text-[10px] text-gray-400 block truncate" title={c.flyer_url}>
                          {c.item_count} items · {c.source} · {c.flyer_url}
                        </span>
                        {preview.length > 0 && !open && (
                          <span className="text-[10px] text-gray-500 dark:text-gray-400 block truncate">
                            e.g. {preview.map((p) => p.price != null ? `${p.name} $${p.price}` : p.name).join(' · ')}
                          </span>
                        )}
                      </button>
                      <button type="button" onClick={() => review(c, 'approve')} title="Approve all — publish as this week's flyer + teach MDL"
                        className="p-1.5 rounded-lg bg-green-500/15 text-green-600 hover:bg-green-500/25">
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => review(c, 'reject')} title="Reject"
                        className="p-1.5 rounded-lg bg-red-500/15 text-red-500 hover:bg-red-500/25">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {open && (
                      <div className="mt-2 border-t border-amber-500/20 pt-2">
                        <div className="max-h-52 overflow-y-auto scrollbar-3d space-y-0.5 pr-1">
                          {items.map((it, i) => {
                            const dropped = excluded.has(i);
                            return (
                              <label key={i} className={`flex items-center gap-2 px-1.5 py-1 rounded text-[11px] cursor-pointer ${dropped ? 'opacity-40' : 'hover:bg-amber-500/10'}`}>
                                <input type="checkbox" checked={!dropped} onChange={() => toggleItem(i)} className="accent-emerald-500 shrink-0" />
                                {it.icon && <img src={it.icon} alt="" className="w-5 h-5 rounded object-cover shrink-0" loading="lazy" />}
                                <span className={`flex-1 min-w-0 truncate text-gray-700 dark:text-gray-200 ${dropped ? 'line-through' : ''}`}>
                                  {it.name}
                                </span>
                                {it.price != null && <span className="text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">${it.price}</span>}
                                {it.category && <span className="text-[9px] px-1 py-0.5 rounded bg-violet-500/10 text-violet-500 shrink-0">{it.category}</span>}
                              </label>
                            );
                          })}
                          {!items.length && <p className="text-[10px] text-gray-400 py-2 text-center">Packet has no parsed items — approve publishes an empty flyer.</p>}
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <span className="text-[10px] text-gray-400">{keptCount}/{items.length} kept — kept items publish + teach MDL</span>
                          <button type="button" disabled={!keptCount}
                            onClick={() => review(c, 'approve', items.filter((_, i) => !excluded.has(i)))}
                            className="ml-auto px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-[10px] font-semibold disabled:opacity-40">
                            Approve {keptCount}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {/* New flyer — week range + optional flyer/PDF link + item lines.
              Item lines ("Milk, 2.99") become scraped_data, which both the
              weekly-ads endpoint and the MDL harvester consume. Scrape pulls
              candidates off the flyer page into the box for review first. */}
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-3 space-y-2">
            <div className="flex gap-2">
              <select value={flyerStore} onChange={(e) => setFlyerStore(e.target.value)}
                className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100">
                <option value="">Store…</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name || s.store_name}{s.chain || s.store_chain ? ` (${s.chain || s.store_chain})` : ''}</option>)}
              </select>
              <input type="date" value={weekStart} onChange={(e) => setWeekStart(e.target.value)} title="Week start"
                className="w-[130px] px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100" />
              <input type="date" value={weekEnd} onChange={(e) => setWeekEnd(e.target.value)} title="Week end"
                className="w-[130px] px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100" />
            </div>
            <div className="flex gap-2">
              <input value={flyerUrl} onChange={(e) => setFlyerUrl(e.target.value)} placeholder="Flyer page URL — paste then Scrape"
                className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 placeholder-gray-400" />
              <input value={pdfUrl} onChange={(e) => setPdfUrl(e.target.value)} placeholder="PDF URL (optional)"
                className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 placeholder-gray-400" />
              <button type="button" onClick={scrape} disabled={scraping || !flyerUrl}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[11px] font-semibold hover:bg-amber-500/25 disabled:opacity-40 transition-colors"
                title="Fetch the flyer page and extract sale items for review">
                <DownloadCloud className={`w-3.5 h-3.5 ${scraping ? 'animate-bounce' : ''}`} />
                {scraping ? 'Scraping…' : 'Scrape'}
              </button>
            </div>
            {scrapeMsg && <p className="text-[10px] text-amber-600 dark:text-amber-400">{scrapeMsg}</p>}
            <textarea value={itemsText} onChange={(e) => setItemsText(e.target.value)} rows={4}
              placeholder={"Sale items, one per line:\nMilk, 2.99\nGround Beef, 4.49\nEggs"}
              className="w-full px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 placeholder-gray-400 font-mono" />
            <button type="button" onClick={saveFlyer} disabled={saving || !flyerStore || !weekStart || !weekEnd}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-violet-500 hover:bg-violet-600 text-white text-xs font-semibold disabled:opacity-40 transition-colors">
              <Plus className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Add weekly ad'}
            </button>
          </div>

          {flyers.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-4">No flyers yet — add this week's ad above.</p>
          ) : (
            <ul className="space-y-1.5">
              {flyers.map((f) => {
                const data = typeof f.scraped_data === 'string' ? (() => { try { return JSON.parse(f.scraped_data); } catch { return null; } })() : f.scraped_data;
                const items = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : []);
                const open = expandedFlyer === f.id;
                return (
                <li key={f.id} className="bg-white dark:bg-gray-800 rounded-lg shadow px-3 py-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-violet-500/15 flex items-center justify-center shrink-0">
                      <Newspaper className="w-3.5 h-3.5 text-violet-500" />
                    </div>
                    <button type="button" onClick={() => setExpandedFlyer(open ? null : f.id)}
                      className="flex-1 min-w-0 text-left" title={items.length ? 'View learned items' : 'No items'}>
                      <span className="text-xs font-semibold text-gray-800 dark:text-gray-100 block truncate">
                        {f.store_name || `Store #${f.store_id}`}
                        {f.chain && <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-500 font-medium">{f.chain}</span>}
                        {items.length > 0 && <ChevronDown className={`inline w-3 h-3 ml-1 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />}
                      </span>
                      <span className="text-[10px] text-gray-400">
                        {f.week_start?.slice(0, 10)} → {f.week_end?.slice(0, 10)}
                        {f.item_count > 0 && ` · ${f.item_count} learned`}
                        {f.flyer_url && ' · link'}
                        {f.pdf_url && ' · pdf'}
                      </span>
                    </button>
                    <button type="button" onClick={() => rescanFlyer(f)} disabled={rescanning === f.id}
                      className="p-1.5 rounded text-gray-400 hover:bg-violet-500/10 hover:text-violet-500 disabled:opacity-40"
                      title="Rescan source — fetch new items + teach MDL">
                      <Radar className={`w-3.5 h-3.5 ${rescanning === f.id ? 'animate-spin' : ''}`} />
                    </button>
                    <button type="button" onClick={() => setFlyerDelete(f)}
                      className="p-1.5 rounded text-gray-400 hover:bg-red-500/10 hover:text-red-500" title="Delete flyer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {rescanMsg[f.id] && (
                    <p className="text-[10px] text-violet-500 mt-1">{rescanMsg[f.id]}</p>
                  )}
                  {open && items.length > 0 && (
                    <div className="mt-2 border-t border-gray-100 dark:border-gray-700 pt-2">
                      <div className="text-[10px] text-gray-400 mb-1">
                        {items.length} learned item{items.length === 1 ? '' : 's'} — taught to MDL (products, prices, categories)
                        {f.flyer_url && <> · <a href={f.flyer_url} target="_blank" rel="noreferrer" className="text-violet-500 hover:underline">source</a></>}
                      </div>
                      <div className="max-h-52 overflow-y-auto scrollbar-3d space-y-0.5 pr-1">
                        {items.map((it, i) => (
                          <div key={i} className="flex items-center gap-2 px-1.5 py-1 rounded text-[11px]">
                            {it.icon
                              ? <img src={it.icon} alt="" className="w-5 h-5 rounded object-cover shrink-0" loading="lazy" />
                              : <span className="w-5 h-5 rounded bg-gray-100 dark:bg-gray-700 shrink-0" />}
                            <span className="flex-1 min-w-0 truncate text-gray-700 dark:text-gray-200">
                              {it.name || it.item_name}
                              {it.brand && <span className="ml-1 text-[9px] text-indigo-400">{it.brand}</span>}
                            </span>
                            {it.price != null && <span className="text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">${it.price}</span>}
                            {it.category && <span className="text-[9px] px-1 py-0.5 rounded bg-violet-500/10 text-violet-500 shrink-0">{it.category}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
      <div className="p-3 space-y-2">
        <div className="flex items-center gap-2">
          <div className="flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-800">
            <Search className="w-3.5 h-3.5 text-gray-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search stores, chains, owners…"
              className="flex-1 bg-transparent text-xs text-gray-800 dark:text-gray-100 placeholder-gray-400 outline-none" />
          </div>
          <button type="button" onClick={load} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700" title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex items-center gap-3 text-[10px] text-gray-400 px-1">
          <span>{stores.length} stores</span>
          <span>{chains.length} chains</span>
          <span className="truncate">{chains.slice(0, 5).join(', ')}{chains.length > 5 ? '…' : ''}</span>
        </div>

        {loading ? (
          <p className="text-xs text-gray-400 text-center py-6">Loading stores…</p>
        ) : filtered.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-6">No stores match.</p>
        ) : (
          <ul className="space-y-1.5">
            {filtered.map((s) => (
              <li key={s.id} className="flex items-center gap-2.5 bg-white dark:bg-gray-800 rounded-lg shadow px-3 py-2">
                <div className="w-7 h-7 rounded-lg bg-violet-500/15 flex items-center justify-center shrink-0">
                  <Store className="w-3.5 h-3.5 text-violet-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-xs font-semibold text-gray-800 dark:text-gray-100 block truncate">
                    {s.name || s.store_name || 'Unnamed store'}
                    {(s.chain || s.store_chain) && (
                      <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-500 font-medium">
                        {s.chain || s.store_chain}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] text-gray-400 flex items-center gap-2 truncate">
                    {s.address && <span className="flex items-center gap-0.5 truncate"><MapPin className="w-2.5 h-2.5 shrink-0" />{s.address}</span>}
                    {s.owner_name && <span className="flex items-center gap-0.5 shrink-0"><User className="w-2.5 h-2.5" />{s.owner_name}</span>}
                    <span className="flex items-center gap-0.5 shrink-0"><Heart className="w-2.5 h-2.5" />{s.favorited_by || 0}</span>
                  </span>
                </div>
                <button type="button" onClick={() => setDeleteTarget(s)}
                  className="p-1.5 rounded text-gray-400 hover:bg-red-500/10 hover:text-red-500" title="Delete store">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      )}

      <ConfirmModal
        isOpen={!!deleteTarget}
        backdropClassName="z-[95] p-4"
        title="Delete store?"
        message={`Remove "${deleteTarget?.name || deleteTarget?.store_name || 'this store'}"? Users who favorited it lose the link.`}
        confirmText="Delete"
        type="danger"
        onConfirm={remove}
        onCancel={() => setDeleteTarget(null)}
      />
      <ConfirmModal
        isOpen={!!flyerDelete}
        backdropClassName="z-[95] p-4"
        title="Delete flyer?"
        message={`Remove the ${flyerDelete?.week_start?.slice(0, 10)} weekly ad for "${flyerDelete?.store_name}"?`}
        confirmText="Delete"
        type="danger"
        onConfirm={removeFlyer}
        onCancel={() => setFlyerDelete(null)}
      />
    </AdminFloatShell>
  );
};

export default StoresFloatPanel;
