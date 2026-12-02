import { useState, useEffect, useCallback } from 'react';
import { Volume2, Link2, MousePointerClick, Hand, Trash2, Power, RefreshCw, Library, Plus } from 'lucide-react';
import AdminFloatShell from './AdminFloatShell';
import ConfirmModal from '../../limbo/modals/ConfirmModal';
import SoundPanel from './SoundPanel';
import api from '../../services/api';

const EVENT_ICONS = { click: MousePointerClick, hover: Hand };

/**
 * BindingsTab — element → sound wiring. The backend has had full bindings
 * CRUD for a while; this is the missing UI: pick a selector, an event,
 * and either a category sound or a specific library file.
 */
const BindingsTab = () => {
  const [bindings, setBindings] = useState([]);
  const [sounds, setSounds] = useState([]);
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState({ selector: '', element_label: '', event: 'click', sound_name: '', sound_id: '' });
  const [adding, setAdding] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [b, s, c] = await Promise.all([
        api.get('/sounds/bindings'),
        api.get('/sounds'),
        api.get('/sounds/categories'),
      ]);
      setBindings(b.data || []);
      setSounds(s.data || []);
      setCategories(c.data || []);
    } catch { /* leave empty */ }
  }, []);

  useEffect(() => { load(); }, [load]);

  const create = async () => {
    if (!form.selector.trim() || (!form.sound_name && !form.sound_id)) return;
    setBusy(true);
    try {
      await api.post('/sounds/bindings', {
        selector: form.selector.trim(),
        element_label: form.element_label.trim(),
        event: form.event,
        sound_name: form.sound_name || null,
        sound_id: form.sound_id || null,
      });
      setForm({ selector: '', element_label: '', event: 'click', sound_name: '', sound_id: '' });
      setAdding(false);
      load();
    } catch (e) { alert(e.response?.data?.error || 'Failed to save binding'); }
    finally { setBusy(false); }
  };

  const toggle = async (b) => {
    try { await api.put(`/sounds/bindings/${b.id}`, { enabled: !b.enabled }); load(); }
    catch { /* ignore */ }
  };

  const remove = async () => {
    try { await api.delete(`/sounds/bindings/${deleteTarget.id}`); load(); }
    catch { /* ignore */ }
    finally { setDeleteTarget(null); }
  };

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {bindings.length} binding{bindings.length === 1 ? '' : 's'} — wire any element's click/hover to a sound.
        </p>
        <div className="flex gap-1.5">
          <button type="button" onClick={load} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700" title="Refresh">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setAdding((v) => !v)}
            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-violet-600 text-white hover:bg-violet-500">
            <Plus className="w-3.5 h-3.5" /> Bind element
          </button>
        </div>
      </div>

      {adding && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-3 space-y-2">
          <input value={form.selector} onChange={(e) => setForm({ ...form, selector: e.target.value })}
            placeholder="CSS selector — e.g. #add-btn or .nav-link"
            className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-gray-100 dark:bg-gray-700 border-0 font-mono text-gray-800 dark:text-gray-100" />
          <input value={form.element_label} onChange={(e) => setForm({ ...form, element_label: e.target.value })}
            placeholder="Label (optional) — 'Add to list button'"
            className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-gray-100 dark:bg-gray-700 border-0 text-gray-800 dark:text-gray-100" />
          <div className="flex gap-1.5 flex-wrap">
            <select value={form.event} onChange={(e) => setForm({ ...form, event: e.target.value })}
              className="text-xs rounded-lg bg-gray-100 dark:bg-gray-700 border-0 text-gray-700 dark:text-gray-200 px-2 py-1.5">
              <option value="click">click</option>
              <option value="hover">hover</option>
            </select>
            <select value={form.sound_name} onChange={(e) => setForm({ ...form, sound_name: e.target.value, sound_id: '' })}
              className="text-xs rounded-lg bg-gray-100 dark:bg-gray-700 border-0 text-gray-700 dark:text-gray-200 px-2 py-1.5">
              <option value="">Category sound…</option>
              {categories.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            <select value={form.sound_id} onChange={(e) => setForm({ ...form, sound_id: e.target.value, sound_name: '' })}
              className="text-xs rounded-lg bg-gray-100 dark:bg-gray-700 border-0 text-gray-700 dark:text-gray-200 px-2 py-1.5 flex-1 min-w-0">
              <option value="">…or specific file</option>
              {sounds.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="flex gap-1.5 justify-end">
            <button type="button" onClick={() => setAdding(false)} className="px-3 py-1.5 text-[11px] rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">Cancel</button>
            <button type="button" onClick={create} disabled={busy || !form.selector.trim() || (!form.sound_name && !form.sound_id)}
              className="px-3 py-1.5 text-[11px] font-medium rounded-lg bg-violet-600 text-white disabled:opacity-40">Save binding</button>
          </div>
        </div>
      )}

      {bindings.length === 0 ? (
        <p className="text-xs text-gray-400 text-center py-6">
          No bindings yet — elements stay silent until you wire them.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {bindings.map((b) => {
            const Icon = EVENT_ICONS[b.event] || MousePointerClick;
            return (
              <li key={b.id} className={`flex items-center gap-2 bg-white dark:bg-gray-800 rounded-lg shadow px-3 py-2 ${!b.enabled ? 'opacity-50' : ''}`}>
                <Icon className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <span className="font-mono text-[11px] text-gray-800 dark:text-gray-100 block truncate">{b.selector}</span>
                  <span className="text-[10px] text-gray-400 truncate block">
                    {b.element_label || 'unlabeled'} · {b.event} → {b.sound_name || b.file_path || 'sound'}
                  </span>
                </div>
                <button type="button" onClick={() => toggle(b)} className="p-1.5 rounded text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700"
                  title={b.enabled ? 'Disable' : 'Enable'}>
                  <Power className={`w-3.5 h-3.5 ${b.enabled ? 'text-emerald-500' : ''}`} />
                </button>
                <button type="button" onClick={() => setDeleteTarget(b)} className="p-1.5 rounded text-gray-400 hover:bg-red-500/10 hover:text-red-500" title="Delete binding">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmModal
        isOpen={!!deleteTarget}
        backdropClassName="z-[95] p-4"
        title="Delete binding?"
        message={`Remove the sound from "${deleteTarget?.selector}"?`}
        confirmText="Delete"
        type="danger"
        onConfirm={remove}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

/**
 * SoundsFloatPanel — sound management rebuilt for the rail: the existing
 * library/uploader (SoundPanel) plus the element-bindings UI the backend
 * always had but no page exposed.
 */
const SoundsFloatPanel = ({ onClose }) => {
  const [tab, setTab] = useState('library');
  return (
    <AdminFloatShell icon={Volume2} accent="violet" title="Sound Studio" width={720} onClose={onClose} panelId="sounds">
      <div className="flex items-center gap-1 px-3 py-2 border-b border-gray-200 dark:border-gray-700 shrink-0">
        {[['library', Library, 'Library'], ['bindings', Link2, 'Element bindings']].map(([k, Icon, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium ${
              tab === k ? 'bg-violet-600 text-white' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}>
            <Icon className="w-3.5 h-3.5" />{label}
          </button>
        ))}
      </div>
      {tab === 'library' ? <div className="p-4"><SoundPanel /></div> : <BindingsTab />}
    </AdminFloatShell>
  );
};

export default SoundsFloatPanel;
