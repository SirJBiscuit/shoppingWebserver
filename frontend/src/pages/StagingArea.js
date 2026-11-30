import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Package, CheckCircle, XCircle, AlertTriangle, ArrowRight, Trash2, Info, X, Home, RotateCcw, HelpCircle } from 'lucide-react';
import stagingAPI from '../services/stagingAPI';
import inventoryAPI from '../services/inventoryAPI';
import * as shoppingAPI from '../api/shopping';
import UnpackOnboarding, { unpackOnboardingKey } from '../components/UnpackOnboarding';
import { useAuth } from '../context/AuthContext';
import StagingItemCard from '../components/staging/StagingItemCard';
import RotationPanel from '../components/staging/RotationPanel';
import Sidebar from '../components/Sidebar';
import ConfirmModal from '../limbo/modals/ConfirmModal';
import { formatQuantityPlain } from '../utils/formatQuantity';

/**
 * StagingArea - Unpack
 * Shows items waiting to be put away with smart rotation suggestions
 */
const StagingArea = () => {
  const { user } = useAuth();
  const [stagingItems, setStagingItems] = useState({ items: [], grouped: {}, total: 0 });
  const [selectedItem, setSelectedItem] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState('grouped'); // 'grouped' or 'comparison'
  const [pantryItems, setPantryItems] = useState([]);
  const [confirmState, setConfirmState] = useState(null); // {title, message, onConfirm, type, confirmText}
  const location = useLocation();
  const navigate = useNavigate();
  // Trip handoff from Dashboard's "complete list" — drives the guided
  // stepper banner until it's dismissed.
  const trip = location.state?.trip || null;
  const dismissTrip = () => navigate(`${location.pathname}${location.search}`, { replace: true, state: {} });
  // Skipped items snapshot carried in trip state — one-tap re-add onto the
  // new active list for things that weren't bought this run.
  const skippedItems = trip?.skippedItems || [];
  const [reAdded, setReAdded] = useState(() => new Set());
  const [reAddFailed, setReAddFailed] = useState(false);

  // Unpack spotlight tour — first visit auto-opens it (after items load
  // so targets exist); the ? header button replays it anytime.
  const [guideOpen, setGuideOpen] = useState(false);
  const tourKey = unpackOnboardingKey(user?.id);
  useEffect(() => {
    if (loading || guideOpen) return;
    if (localStorage.getItem(tourKey)) return;
    const t = setTimeout(() => setGuideOpen(true), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, tourKey]);
  const closeGuide = () => {
    setGuideOpen(false);
    localStorage.setItem(tourKey, 'true');
  };

  const reAddSkipped = async (item) => {
    try {
      const lists = await shoppingAPI.getLists();
      const active = (lists?.data || []).find(l => l.status === 'active' || l.status == null)
        || (lists?.data || [])[0];
      if (!active) throw new Error('no active list');
      await shoppingAPI.addItem(active.id, {
        itemName: item.item_name,
        quantity: item.quantity || 1,
        unit: item.unit || '',
        price: item.price || 0,
        category: item.category || undefined,
        icon: item.icon || undefined,
      });
      setReAdded(prev => new Set([...prev, item.item_name]));
      setReAddFailed(false);
    } catch (e) {
      console.error('Re-add skipped item failed:', e);
      setReAddFailed(true);
    }
  };

  useEffect(() => {
    loadStagingItems();
    loadPantryPreview();
  }, []);

  const loadStagingItems = async () => {
    try {
      setLoading(true);
      const response = await stagingAPI.getStagingItems();
      setStagingItems(response.data);
    } catch (error) {
      console.error('Error loading staging items:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadPantryPreview = async () => {
    try {
      const response = await inventoryAPI.getItems();
      // getItems unwraps axios' .data already — accept array or {items} shapes
      const items = Array.isArray(response) ? response : (response?.items || response?.data?.items || []);
      const recentItems = items.slice(0, 20);
      setPantryItems(recentItems);
    } catch (error) {
      console.error('Error loading pantry preview:', error);
    }
  };

  const handleSelectItem = async (item) => {
    setSelectedItem(item);
    
    // Load suggestions for this item
    try {
      const response = await stagingAPI.getSuggestions(item.id);
      setSuggestions(response.data.suggestions || []);
    } catch (error) {
      console.error('Error loading suggestions:', error);
      setSuggestions([]);
    }
  };

  const handlePutAway = async (itemId) => {
    try {
      await stagingAPI.putAwayItem(itemId);
      await loadStagingItems();
      setSelectedItem(null);
      setSuggestions([]);
    } catch (error) {
      console.error('Error putting away item:', error);
      alert('Failed to put away item');
    }
  };

  const handlePutAwayAll = () => {
    setConfirmState({
      title: 'Put Away All?',
      message: 'Move all staging items into Kitchen Inventory?',
      confirmText: 'Put Away All',
      type: 'info',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await stagingAPI.putAwayAll();
          await loadStagingItems();
          setSelectedItem(null);
          setSuggestions([]);
        } catch (error) {
          console.error('Error putting away all items:', error);
        }
      }
    });
  };

  const handleRemoveItem = (itemId) => {
    setConfirmState({
      title: 'Remove Item?',
      message: 'Remove this item from staging? It will not be added to inventory.',
      confirmText: 'Remove',
      type: 'danger',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await stagingAPI.removeItem(itemId);
          await loadStagingItems();
          if (selectedItem?.id === itemId) {
            setSelectedItem(null);
            setSuggestions([]);
          }
        } catch (error) {
          console.error('Error removing item:', error);
        }
      }
    });
  };

  const handleResolveSuggestion = async (suggestionId, actionType) => {
    try {
      await stagingAPI.resolveSuggestion(suggestionId, actionType);
      // Reload suggestions
      if (selectedItem) {
        const response = await stagingAPI.getSuggestions(selectedItem.id);
        setSuggestions(response.data.suggestions || []);
      }
    } catch (error) {
      console.error('Error resolving suggestion:', error);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-xl text-gray-600 dark:text-gray-400">Loading...</div>
      </div>
    );
  }

  const { grouped, total } = stagingItems;

  return (
    <div className="flex min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* Sidebar */}
      <Sidebar />
      
      {/* Main Content */}
      <div className="flex-1 p-4">
        {/* Guided trip banner — replaces the how-to while a just-completed
            trip is being unpacked. Stepper: shopped → put away → inventory. */}
        {trip && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-7xl mx-auto mb-6"
          >
            <div className="bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl p-6 text-white shadow-lg relative" data-staging-tour="banner">
              <button
                type="button"
                onClick={dismissTrip}
                className="absolute top-4 right-4 text-white/60 hover:text-white transition-colors"
                aria-label="Dismiss trip guide"
              >
                <X size={20} />
              </button>
              <h2 className="text-2xl font-bold mb-1">Trip complete — {trip.listName ? `"${trip.listName}"` : 'your list'}</h2>
              <p className="text-sm opacity-90 mb-4">
                {trip.checkedCount ?? 0} of {trip.itemCount ?? 0} items checked off
                {typeof trip.totalCost === 'number' ? ` · $${trip.totalCost.toFixed(2)} spent` : ''}
              </p>
              <div className="flex items-center gap-2 flex-wrap">
                {[
                  { label: 'Shopped', state: 'done' },
                  { label: total > 0 ? `${total} left to put away` : 'All put away', state: total > 0 ? 'current' : 'done' },
                  { label: 'Home Inventory', state: total > 0 ? 'pending' : 'done' },
                ].map((s, i, arr) => (
                  <React.Fragment key={s.label}>
                    <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold ${
                      s.state === 'done' ? 'bg-white/20 text-white'
                      : s.state === 'current' ? 'bg-white text-emerald-700 shadow-md'
                      : 'bg-black/20 text-white/60'}`}>
                      {s.state === 'done' && <CheckCircle size={15} />}
                      {s.label}
                    </span>
                    {i < arr.length - 1 && <ArrowRight size={16} className="text-white/70" />}
                  </React.Fragment>
                ))}
              </div>
              {(trip.stagedCount === 0 && (trip.checkedCount ?? 0) > 0) && (
                <p className="mt-3 text-sm bg-black/20 rounded-lg px-3 py-2 inline-block">
                  Checked items didn't reach Unpack — they may already be staged or the move failed. Refresh to re-check.
                </p>
              )}
            </div>
          </motion.div>
        )}

        {/* Skipped items tray — unchecked items from the trip that would
            otherwise vanish. Re-add them onto the new list in one tap. */}
        {skippedItems.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-7xl mx-auto mb-6"
          >
            <div className="bg-amber-50 dark:bg-amber-900/20 border-2 border-dashed border-amber-300 dark:border-amber-700 rounded-2xl p-4" data-staging-tour="skipped">
              <div className="flex items-center gap-2 mb-2 px-0.5">
                <RotateCcw className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span className="text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                  Didn't buy ({skippedItems.length}) — tap + to put back on your list
                </span>
              </div>
              {reAddFailed && (
                <p className="text-xs text-red-600 dark:text-red-400 mb-2 px-0.5">
                  Couldn't add to your list — try again from the list page.
                </p>
              )}
              <div className="flex gap-2 overflow-x-auto scrollbar-3d pb-1">
                {skippedItems.filter(i => !reAdded.has(i.item_name)).map((item) => (
                  <div
                    key={`skipped-${item.item_name}`}
                    className="flex-shrink-0 flex items-center gap-1.5 pl-2.5 pr-1 py-1.5 rounded-full border-2 border-dashed border-amber-300 dark:border-amber-700 bg-white dark:bg-gray-800"
                  >
                    <span className="text-sm text-gray-700 dark:text-gray-300 whitespace-nowrap max-w-[9rem] truncate">
                      {item.item_name}
                    </span>
                    {item.quantity > 1 && (
                      <span className="text-[10px] text-gray-400">×{item.quantity}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => reAddSkipped(item)}
                      className="w-6 h-6 flex items-center justify-center rounded-full bg-amber-200 dark:bg-amber-800 hover:bg-amber-300 dark:hover:bg-amber-700 text-amber-800 dark:text-amber-200 font-bold text-sm tap-target"
                      title={`Re-add ${item.item_name} to your list`}
                    >
                      +
                    </button>
                  </div>
                ))}
                {skippedItems.every(i => reAdded.has(i.item_name)) && (
                  <span className="text-xs text-amber-700 dark:text-amber-300 py-1.5 px-1">
                    All skipped items are back on your list
                  </span>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* Instructions Banner */}
        {!trip && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-7xl mx-auto mb-6"
        >
          <div className="bg-gradient-to-r from-blue-500 to-purple-600 rounded-2xl p-6 text-white shadow-lg">
            <div className="flex items-start gap-4">
              <Info size={32} className="flex-shrink-0 mt-1" />
              <div>
                <h2 className="text-2xl font-bold mb-3">How to Use Unpack</h2>
                <ol className="space-y-2 text-sm opacity-90">
                  <li className="flex items-start gap-2">
                    <span className="font-bold">1.</span>
                    <span>Complete a shopping trip - items automatically appear here</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-bold">2.</span>
                    <span>Click on an item to see smart suggestions (use old items first, discard expired)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-bold">3.</span>
                    <span>Review rotation recommendations to prevent food waste</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-bold">4.</span>
                    <span>Put away items to Kitchen Inventory when ready</span>
                  </li>
                </ol>
              </div>
            </div>
          </div>
        </motion.div>
        )}

        {/* Header */}
        <div className="max-w-7xl mx-auto mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-3">
              🛒 Unpack
            </h1>
            <p className="text-gray-600 dark:text-gray-400 mt-1">
              {total} item{total !== 1 ? 's' : ''} waiting to be put away
            </p>
          </div>

          <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="p-2.5 rounded-lg text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors"
            title="Unpack guide — replay the tour"
          >
            <HelpCircle size={20} />
          </button>
          {total > 0 && (
            <button
              data-staging-tour="put-away-all"
              onClick={handlePutAwayAll}
              className="px-6 py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 transition-colors flex items-center gap-2"
            >
              <CheckCircle size={20} />
              Put Away All
            </button>
          )}
          </div>
        </div>
      </div>

      {total === 0 ? (
        <div className="max-w-7xl mx-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-12 text-center"
          >
            <motion.div
              animate={{ rotate: [0, -10, 10, 0] }}
              transition={{ duration: 1.5, repeat: Infinity, repeatDelay: 2 }}
              className="text-6xl mb-4 inline-block"
            >
              {trip ? '🎉' : '🛒'}
            </motion.div>
            {trip ? (
              <>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
                  All Put Away!
                </h2>
                <p className="text-gray-600 dark:text-gray-400 mb-6">
                  Everything from {trip.listName ? `"${trip.listName}"` : 'your trip'} is in your Home Inventory
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/pantry')}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-600 text-white rounded-lg font-semibold hover:bg-emerald-700 transition-colors shadow-md"
                >
                  <Home size={20} />
                  View Home Inventory
                </button>
              </>
            ) : (
              <>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
                  Nothing Here Yet
                </h2>
                <p className="text-gray-600 dark:text-gray-400">
                  Complete a shopping trip to move items here for organized put-away
                </p>
              </>
            )}
          </motion.div>
        </div>
      ) : (
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Left: Staging Items */}
          <div className="lg:col-span-2 space-y-6" data-staging-tour="items">
            {/* Fridge Items */}
            {grouped.fridge && grouped.fridge.length > 0 && (
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-6">
                <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                  🧊 Fridge Items ({grouped.fridge.length})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {grouped.fridge.map(item => (
                    <StagingItemCard
                      key={item.id}
                      item={item}
                      isSelected={selectedItem?.id === item.id}
                      onSelect={() => handleSelectItem(item)}
                      onPutAway={() => handlePutAway(item.id)}
                      onRemove={() => handleRemoveItem(item.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Freezer Items */}
            {grouped.freezer && grouped.freezer.length > 0 && (
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-6">
                <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                  ❄️ Freezer Items ({grouped.freezer.length})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {grouped.freezer.map(item => (
                    <StagingItemCard
                      key={item.id}
                      item={item}
                      isSelected={selectedItem?.id === item.id}
                      onSelect={() => handleSelectItem(item)}
                      onPutAway={() => handlePutAway(item.id)}
                      onRemove={() => handleRemoveItem(item.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Pantry Items */}
            {grouped.pantry && grouped.pantry.length > 0 && (
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-6">
                <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                  🥫 Pantry Items ({grouped.pantry.length})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {grouped.pantry.map(item => (
                    <StagingItemCard
                      key={item.id}
                      item={item}
                      isSelected={selectedItem?.id === item.id}
                      onSelect={() => handleSelectItem(item)}
                      onPutAway={() => handlePutAway(item.id)}
                      onRemove={() => handleRemoveItem(item.id)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Middle: Rotation Panel */}
          <div className="lg:col-span-1" data-staging-tour="rotation">
            <div className="sticky top-4">
              {selectedItem ? (
                <RotationPanel
                  item={selectedItem}
                  suggestions={suggestions}
                  onPutAway={() => handlePutAway(selectedItem.id)}
                  onResolveSuggestion={handleResolveSuggestion}
                  onClose={() => {
                    setSelectedItem(null);
                    setSuggestions([]);
                  }}
                />
              ) : (
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-6 text-center">
                  <AlertTriangle size={48} className="mx-auto text-gray-400 mb-4" />
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                    Select an Item
                  </h3>
                  <p className="text-gray-600 dark:text-gray-400 text-sm">
                    Click on an item to see rotation suggestions and put it away
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Far Right: Pantry Preview */}
          <div className="lg:col-span-1" data-staging-tour="pantry">
            <div className="sticky top-4">
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg overflow-hidden">
                <div className="bg-gradient-to-r from-green-500 to-emerald-600 p-4 text-white">
                  <h3 className="font-bold text-lg flex items-center gap-2">
                    🏠 Current Pantry
                  </h3>
                  <p className="text-xs opacity-90 mt-1">What you already have</p>
                </div>
                
                <div className="max-h-[600px] overflow-y-auto custom-scrollbar">
                  {pantryItems.length === 0 ? (
                    <div className="p-6 text-center text-gray-500 dark:text-gray-400">
                      <Package size={32} className="mx-auto mb-2 opacity-50" />
                      <p className="text-sm">No items in pantry yet</p>
                    </div>
                  ) : (
                    <div className="p-4 space-y-2">
                      {pantryItems.map((item, index) => (
                        <div
                          key={item.id}
                          className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600 transition-all animate-fade-in"
                          style={{ animationDelay: `${index * 50}ms` }}
                        >
                          <div className="text-2xl">{item.image_url || item.item_icon || '📦'}</div>
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                              {item.item_name}
                            </p>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                              {formatQuantityPlain(item.current_quantity)} {item.unit}
                            </p>
                          </div>
                          <div className="text-xs text-gray-400">
                            {item.storage_location === 'fridge' && '🧊'}
                            {item.storage_location === 'freezer' && '❄️'}
                            {item.storage_location === 'pantry' && '🥫'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>

      {/* Confirmation modal */}
      <ConfirmModal
        isOpen={!!confirmState}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmText={confirmState?.confirmText || 'Confirm'}
        type={confirmState?.type || 'danger'}
        onConfirm={confirmState?.onConfirm || (() => setConfirmState(null))}
        onCancel={() => setConfirmState(null)}
      />

      {/* Unpack spotlight tour */}
      <UnpackOnboarding open={guideOpen} onClose={closeGuide} />
    </div>
  );
};

export default StagingArea;
