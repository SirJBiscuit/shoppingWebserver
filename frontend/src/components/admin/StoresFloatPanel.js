import { useState, useEffect, useCallback } from 'react';
import { Store, Search, Trash2, RefreshCw, MapPin, Heart, User } from 'lucide-react';
import AdminFloatShell from './AdminFloatShell';
import ConfirmModal from '../../limbo/modals/ConfirmModal';
import api from '../../services/api';

/**
 * StoresFloatPanel — the retired "Manage Stores" sidebar surface as a rail
 * panel: every store_location in the system, who owns it, who favorites
 * it, and removal for dead/duplicate entries.
 */
const StoresFloatPanel = ({ onClose }) => {
  const [stores, setStores] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { const { data } = await api.get('/stores/admin/all'); setStores(data.stores || []); }
    catch { setStores([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const remove = async () => {
    try { await api.delete(`/stores/admin/${deleteTarget.id}`); load(); }
    catch (e) { alert(e.response?.data?.error || 'Delete failed'); }
    finally { setDeleteTarget(null); }
  };

  const filtered = stores.filter((s) => {
    if (!q) return true;
    const hay = `${s.name || ''} ${s.store_name || ''} ${s.chain || ''} ${s.address || ''} ${s.owner_name || ''}`.toLowerCase();
    return hay.includes(q.toLowerCase());
  });

  const chains = [...new Set(stores.map((s) => s.chain || s.store_chain).filter(Boolean))];

  return (
    <AdminFloatShell icon={Store} accent="violet" title="Store Admin" width={660} onClose={onClose} panelId="stores">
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
    </AdminFloatShell>
  );
};

export default StoresFloatPanel;
