import { useEffect, useState } from 'react';
import { Check, ListPlus, Search, ShoppingCart } from 'lucide-react';
import { motion } from 'framer-motion';
import ModalShell from './ui/ModalShell';
import * as shoppingAPI from '../api/shopping';

/**
 * SendToListModal — the reusable "send to a shopping list" picker.
 *
 * Anywhere something can be dropped onto a list (recipe ingredients,
 * expiring items, re-added staples, shared items from other users),
 * open this and hand it onPick(list). One tap = send, a check ripple
 * confirms, then the parent gets the callback.
 *
 * Options arrive pre-shaped so the same popup scheme can serve other
 * send targets later (users, lists, containers):
 *   { id, label, icon, sublabel, badge }
 *
 * Props:
 *  isOpen, onClose, title, itemLabel ("24 ingredients" etc),
 *  options            target rows (default: user's active shopping lists)
 *  onPick(option)     called with the chosen target (option.id null = new list)
 *  onCreate(name)     optional custom create handler; default creates a
 *                     shopping list and picks it
 *  defaultNewName     prefill for the "New list" mode (e.g. the recipe name)
 *  newListHint        helper line under the new-list input
 *  emptyText          override the no-lists message
 */
const SendToListModal = ({
  isOpen,
  onClose,
  title = 'Send to a list',
  itemLabel,
  options = null,
  onPick,
  onCreate = null,
  defaultNewName = '',
  newListHint,
  emptyText = 'No lists yet — create one below',
}) => {
  const [mode, setMode] = useState('existing'); // 'existing' | 'new'
  const [query, setQuery] = useState('');
  const [lists, setLists] = useState(null);
  const [pickedId, setPickedId] = useState(null);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setMode('existing');
    setQuery('');
    setPickedId(null);
    setNewName(defaultNewName);
    if (options) { setLists(options); return; }
    let cancelled = false;
    shoppingAPI.getLists()
      .then((r) => {
        if (cancelled) return;
        const rows = Array.isArray(r.data) ? r.data : [];
        setLists(rows.map(l => ({
          id: l.id,
          label: l.name,
          icon: '🛒',
          sublabel: [
            l.store_name,
            `${l.item_count ?? 0} item${(l.item_count ?? 0) === 1 ? '' : 's'}`,
          ].filter(Boolean).join(' · '),
          raw: l,
        })));
      })
      .catch(() => { if (!cancelled) setLists([]); });
    return () => { cancelled = true; };
  }, [isOpen, options, defaultNewName]);

  const q = query.trim().toLowerCase();
  const rows = lists || [];
  const filtered = q ? rows.filter(r => r.label?.toLowerCase().includes(q)) : rows;

  const pick = (row) => {
    if (pickedId != null) return; // one send per open
    setPickedId(row.id);
    // Brief check ripple before the parent fires + the modal closes
    setTimeout(() => onPick?.(row.raw || row), 350);
  };

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name || saving) return;
    setSaving(true);
    try {
      if (onCreate) {
        await onCreate(name);
      } else {
        const r = await shoppingAPI.createList({ name });
        pick({ id: r.data.id, label: name, icon: '🛒', raw: r.data });
      }
    } catch {
      // leave the form open so the user can retry
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell isOpen={isOpen} onClose={onClose} title={title} maxWidth="max-w-sm" bodyClass="p-3">
      {itemLabel && (
        <p className="text-xs text-gray-500 dark:text-gray-400 -mt-1 mb-2 px-0.5">{itemLabel}</p>
      )}

      {/* Existing list vs a freshly generated one — the explicit choice */}
      <div className="flex gap-1 p-0.5 mb-2 rounded-lg bg-gray-100 dark:bg-gray-700/60">
        {[['existing', 'Pick a list'], ['new', 'New list']].map(([m, label]) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              mode === m
                ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'new' ? (
        <div className="py-1">
          <input
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
            placeholder="New list name"
            className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:border-primary-500 focus:outline-none"
          />
          {newListHint && (
            <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1.5 px-0.5">{newListHint}</p>
          )}
          <button
            type="button"
            onClick={handleCreate}
            disabled={!newName.trim() || saving}
            className="w-full mt-2.5 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-semibold bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50 transition-colors"
          >
            <ListPlus className="w-4 h-4" />
            {saving ? 'Creating…' : 'Create list & send'}
          </button>
        </div>
      ) : (
        <>
      {/* Search — same pattern as the other quick pickers */}
      <div className="relative mb-2">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search lists…"
          className="w-full pl-8 pr-2.5 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:border-primary-500 focus:outline-none"
        />
      </div>

      {/* List rows — tall tap targets, staggered in, check ripple on pick */}
      <div className="space-y-1.5 max-h-[55vh] overflow-y-auto scrollbar-3d -mx-1 px-1">
        {lists === null && (
          <p className="text-center text-xs text-gray-400 py-6">Loading lists…</p>
        )}
        {lists !== null && filtered.map((row, i) => {
          const picked = pickedId === row.id;
          return (
            <motion.button
              key={row.id}
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i * 0.03, 0.3) }}
              onClick={() => pick(row)}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left transition-all ${
                picked
                  ? 'bg-primary-600 text-white shadow-md'
                  : 'bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-200 hover:bg-primary-50 dark:hover:bg-primary-900/30 hover:shadow'
              }`}
            >
              <span className="text-xl leading-none flex-shrink-0">{row.icon || '🛒'}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium truncate">{row.label}</span>
                {row.sublabel && (
                  <span className={`block text-[11px] truncate ${picked ? 'text-white/80' : 'text-gray-400 dark:text-gray-500'}`}>
                    {row.sublabel}
                  </span>
                )}
              </span>
              {row.badge}
              {picked
                ? <Check size={18} className="flex-shrink-0" />
                : <ShoppingCart size={15} className="flex-shrink-0 text-gray-300 dark:text-gray-600" />}
            </motion.button>
          );
        })}
        {lists !== null && filtered.length === 0 && rows.length === 0 && (
          <p className="text-center text-xs text-gray-400 py-6">{emptyText}</p>
        )}
        {lists !== null && filtered.length === 0 && rows.length > 0 && (
          <p className="text-center text-xs text-gray-400 py-4">No matches for “{query.trim()}”</p>
        )}
      </div>

        </>
      )}
    </ModalShell>
  );
};

export default SendToListModal;
