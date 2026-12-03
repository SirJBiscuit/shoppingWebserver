import React, { useState, useRef, useEffect } from 'react';
import { Check, Trash2, Edit2, Smile, Sparkles, MapPin, Copy, FileText, Eye, MoreVertical, Tag, Heart, X, List, LayoutGrid, Scale } from 'lucide-react';
import { motion } from 'framer-motion';
import CustomEditPanel from './CustomEditPanel';
import CustomContextMenu from './CustomContextMenu';
import CustomSwipeActions from './CustomSwipeActions';
import FavoritePicker from './FavoritePicker';
import { getFavorites, reportAisle } from '../api/mdl';
import { Portal, useIsMobile } from '../utils/autoPlacement';
import CustomNumberPad from './CustomNumberPad';
// import ItemTooltip from './ItemTooltip'; // Component doesn't exist
// import SmartSuggestionTooltip from './SmartSuggestionTooltip'; // Component doesn't exist
import { detectIcon, detectCategory, canonicalizeCategory, getCategoryIcon, getCategoryOrder } from '../utils/categoryDetector';
import { getAisleForCategory, sortItemsByStoreAisle } from '../data/storeLayouts';
import { formatQuantityPlain } from '../utils/formatQuantity';
import { playSound } from '../utils/soundEffects';
import { EditableContainer } from './editor/EditorOverlay';
import { useEditor } from '../contexts/EditorContext';
import ItemIcon from './ItemIcon';
import QuickIconPicker from './QuickIconPicker';
import QuickCategoryPicker from './QuickCategoryPicker';
import QuickAislePicker from './QuickAislePicker';
import QuickUnitPicker from './QuickUnitPicker';
import QuantityStepper from './QuantityStepper';

const ItemList = (props) => {
  const { items, onToggleCheck, onDelete, onEdit, onCopyMove, triggerAnimation, nextItemId, hideCategories = false, storeName = null, onLookForThis } = props;
  const { isEditorActive, selectWidget, selectedWidget, widgetProperties } = useEditor();
  const aveProps = widgetProperties['item-list'] || {};
  
  return (
    <EditableContainer
      isEditorActive={isEditorActive}
      componentName="Shopping List Items"
      onSelect={() => selectWidget('item-list', 'dashboard')}
      isSelected={selectedWidget?.id === 'item-list'}
    >
      <ItemListContent 
        {...props}
        {...aveProps}
      />
    </EditableContainer>
  );
};

// Faded "suggested" placeholder row — tap anywhere to convert to a real item.
const GhostRow = ({ ghost, onAdd }) => (
  <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 bg-gray-50/60 dark:bg-gray-800/40 opacity-60 hover:opacity-100 transition-opacity">
    <button
      type="button"
      onClick={() => onAdd(ghost)}
      className="flex items-center gap-2 flex-1 min-w-0 tap-target rounded"
      title={`Suggested — tap to add "${ghost.item}"`}
    >
      {ghost.icon && <ItemIcon icon={ghost.icon} fallback="💡" emojiClass="text-base" imgClass="w-5 h-5 rounded object-cover" />}
      <span className="text-sm text-gray-600 dark:text-gray-300 truncate">{ghost.item}</span>
      {ghost.quantity ? (
        <span className="text-[10px] text-gray-400 flex-shrink-0">{ghost.quantity} {ghost.unit}</span>
      ) : null}
    </button>
    <button
      type="button"
      onClick={() => onAdd(ghost)}
      className="w-6 h-6 flex-shrink-0 flex items-center justify-center rounded-full bg-primary-100 dark:bg-primary-900/40 hover:bg-primary-200 dark:hover:bg-primary-900/60 text-primary-600 dark:text-primary-300 font-bold text-sm tap-target"
      title={`Add ${ghost.item} to list`}
    >
      +
    </button>
  </div>
);

const ItemListContent = (props) => {
  const { 
    items, 
    onToggleCheck, 
    onDelete, 
    onEdit, 
    onCopyMove, 
    triggerAnimation, 
    nextItemId, 
    hideCategories = false, 
    storeName = null, 
    onLookForThis,
    onQuantityChange,
    onPriceUpdate,
    onAisleChange,
    onUnitChange,
    onToggleSplurge,
    onToggleCategories,
    ghostItems = [],
    onGhostAdd,
    // AVE Properties
    showCheckboxes = true,
    showPrices = true,
    showQuantities = true,
    showCategories = true,
    showIcons = true,
    showAisles = true,
    strikethroughCompleted = true,
    hideCompleted = false,
    sortBy = 'manual',
    compactView = false,
    itemSpacing = 8,
    fontSize = 'medium'
  } = props;
  const [editingItem, setEditingItem] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [noteItem, setNoteItem] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [editAnchor, setEditAnchor] = useState(null);
  const [iconPickTarget, setIconPickTarget] = useState(null); // {item, anchor}

  // Compact picker anchored to the clicked item icon.
  const openIconPicker = (target, event) => {
    const src = event?.currentTarget
      || (document.activeElement !== document.body ? document.activeElement : null);
    const r = src?.getBoundingClientRect?.();
    setIconPickTarget({
      item: target,
      anchor: r ? { cx: r.left + r.width / 2, top: r.top, bottom: r.bottom } : null
    });
  };

  // Opens the edit panel near the clicked button — the focused element's
  // rect doubles as the click anchor; falls back to centered when absent.
  const openEditPanel = (target) => {
    const el = document.activeElement;
    const r = el && el !== document.body ? el.getBoundingClientRect() : null;
    setEditAnchor(r ? { cx: r.left + r.width / 2, top: r.top, bottom: r.bottom } : null);
    setEditingItem(target);
    setShowEditModal(true);
  };

  // Cross-store price comparison — one batched fetch for all unchecked items
  const [priceCompare, setPriceCompare] = useState({});

  // Household favorites — one batched fetch, indexed by item name (lowercase)
  const [itemFavorites, setItemFavorites] = useState({});
  const [favItem, setFavItem] = useState(null); // item for "whose favorite?" modal
  useEffect(() => {
    let cancelled = false;
    getFavorites('item').then((favs) => {
      if (cancelled || !favs?.length) { setItemFavorites({}); return; }
      const idx = {};
      for (const f of favs) {
        const k = (f.entity_name || '').toLowerCase();
        idx[k] = idx[k] || [];
        idx[k].push(f);
      }
      setItemFavorites(idx);
    });
    return () => { cancelled = true; };
  }, [favItem]); // re-fetch after the favorite picker closes
  const itemsKey = items.map(i => `${i.item_name}:${i.is_checked}`).join('|');
  useEffect(() => {
    const names = [...new Set(
      items.filter(i => !i.is_checked).map(i => (i.item_name || '').toLowerCase().trim()).filter(Boolean)
    )].slice(0, 50);
    if (!names.length) { setPriceCompare({}); return; }
    const token = localStorage.getItem('token');
    if (!token) return;
    let cancelled = false;
    fetch('/api/stores/prices/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ items: names })
    })
      .then(r => (r.ok ? r.json() : null))
      .then(data => { if (!cancelled && data) setPriceCompare(data.prices || {}); })
      .catch(() => {}); // price compare is best-effort
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey]);
  // Named labels under action buttons — user can hide them, choice persists
  const [showButtonLabels, setShowButtonLabels] = useState(
    () => localStorage.getItem('itemListButtonLabels') !== 'false'
  );
  const toggleButtonLabels = () => {
    setShowButtonLabels(prev => {
      localStorage.setItem('itemListButtonLabels', String(!prev));
      return !prev;
    });
  };
  // Group items by name to combine duplicates
  const combinedItems = items.reduce((acc, item) => {
    const key = item.item_name.toLowerCase();
    if (!acc[key]) {
      acc[key] = {
        ...item,
        count: 1,
        totalQuantity: item.quantity,
        totalPrice: (item.price || 0) * item.quantity,
        ids: [item.id]
      };
    } else {
      acc[key].count += 1;
      acc[key].totalQuantity += item.quantity;
      acc[key].totalPrice += (item.price || 0) * item.quantity;
      acc[key].ids.push(item.id);
    }
    return acc;
  }, {});

  // Group by category — canonicalize so legacy free-text categories
  // ('Meat', 'Pantry', ...) land in their canonical group with the right icon
  const groupedItems = Object.values(combinedItems).reduce((acc, item) => {
    const category = canonicalizeCategory(item.category_name || item.category);
    if (!acc[category]) {
      acc[category] = {
        items: [],
        icon: item.category_icon || getCategoryIcon(category),
        order: item.category_order || getCategoryOrder(category)
      };
    }
    acc[category].items.push(item);
    return acc;
  }, {});

  // Sort categories by shopping order (pantry first, frozen last)
  const categories = Object.keys(groupedItems).sort((a, b) => {
    return groupedItems[a].order - groupedItems[b].order;
  });

  if (items.length === 0) {
    return (
      <div className="text-center py-12 text-gray-500 dark:text-gray-400">
        <p className="text-lg">Your shopping list is empty</p>
        <p className="text-sm mt-2">Add items above or use smart suggestions</p>
      </div>
    );
  }

  // Filter out completed items if hideCompleted is true
  const filteredCombinedItems = hideCompleted
    ? Object.fromEntries(Object.entries(combinedItems).filter(([_, item]) => !item.is_checked))
    : combinedItems;

  // Flatten items if hiding categories
  const displayItems = (hideCategories || !showCategories) 
    ? Object.values(filteredCombinedItems)
    : null;

  // Font size classes
  const fontSizeClass = {
    small: 'text-sm',
    medium: 'text-base',
    large: 'text-lg'
  }[fontSize] || 'text-base';

  // Ghost suggestion rows — faded "tap to add" placeholders inside the list.
  // Up to 2 sit under the suggestion's canonical category; the rest collect
  // in a trailing "Suggested" block (or all of them in flat mode).
  const onListGhostNames = new Set(items.map((i) => (i.item_name || '').toLowerCase()));
  const ghosts = (ghostItems || [])
    .filter((g) => g && g.item && !onListGhostNames.has(String(g.item).toLowerCase()))
    .slice(0, 10);
  const ghostsByCat = {};
  ghosts.forEach((g, i) => {
    const cat = canonicalizeCategory(g.category);
    if (!ghostsByCat[cat]) ghostsByCat[cat] = [];
    ghostsByCat[cat].push(i);
  });
  const catGroupSet = new Set(categories);
  const shownPerCat = {};
  const trailingGhostIdx = [];
  ghosts.forEach((g, i) => {
    const cat = canonicalizeCategory(g.category);
    if (catGroupSet.has(cat)) {
      const n = shownPerCat[cat] || 0;
      if (n < 2) { shownPerCat[cat] = n + 1; return; }
    }
    trailingGhostIdx.push(i);
  });
  const flatGhostIdx = (hideCategories || !showCategories) ? ghosts.map((_, i) => i) : trailingGhostIdx;

  return (
    <>
    <div data-tutorial="item-row" className={`space-y-${Math.floor(itemSpacing / 4)} shopping-list-scroll custom-scrollbar max-h-[calc(100vh-400px)] pr-2 ${fontSizeClass}`}>
      {/* View mode (List / Categories) + button-label toggles — pills with
          mini switches so the controls read as settings, not stray text
          links. List mode is the default; both persist. */}
      <div className="flex justify-end mb-1 gap-2">
        {onToggleCategories && (
          <div className="inline-flex rounded-full border border-gray-300 dark:border-gray-600 overflow-hidden text-xs font-semibold" role="group" aria-label="List view mode">
            <button
              type="button"
              onClick={() => onToggleCategories(true)}
              className={`px-2.5 py-1 flex items-center gap-1 transition-colors ${
                hideCategories
                  ? 'bg-primary-500 text-white'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
              title="Flat list — one row per item"
            >
              <List className="w-3 h-3" /> List
            </button>
            <button
              type="button"
              onClick={() => onToggleCategories(false)}
              className={`px-2.5 py-1 flex items-center gap-1 transition-colors ${
                !hideCategories
                  ? 'bg-primary-500 text-white'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
              title="Group items by category"
            >
              <LayoutGrid className="w-3 h-3" /> Groups
            </button>
          </div>
        )}
        <button
          onClick={toggleButtonLabels}
          title={showButtonLabels ? 'Hide the captions under the item action buttons' : 'Show the captions under the item action buttons'}
          className={`inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full border text-xs font-semibold transition-colors ${
            showButtonLabels
              ? 'bg-primary-50 dark:bg-primary-900/30 border-primary-300 dark:border-primary-700 text-primary-700 dark:text-primary-300'
              : 'bg-gray-100 dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400'
          }`}
        >
          <Tag className="w-3 h-3" />
          Labels
          <span className={`w-6 h-3.5 rounded-full relative transition-colors ${
            showButtonLabels ? 'bg-primary-500' : 'bg-gray-300 dark:bg-gray-600'
          }`}>
            <span className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-white shadow transition-all ${
              showButtonLabels ? 'left-3' : 'left-0.5'
            }`} />
          </span>
        </button>
      </div>
      {(hideCategories || !showCategories) ? (
        // Flat list without categories
        <div className="space-y-2">
          {displayItems.map((item) => (
            <ItemCard 
              key={item.id} 
              item={item} 
              onToggleCheck={onToggleCheck}
              onDelete={onDelete}
              onCopyMove={onCopyMove}
              triggerAnimation={triggerAnimation}
              isNextItem={item.id === nextItemId}
              onOpenEdit={openEditPanel}
              onQuickIcon={openIconPicker}
              setEditingItem={setEditingItem}
              setShowEditModal={setShowEditModal}
              setNoteItem={setNoteItem}
              setNoteText={setNoteText}
              onLookForThis={onLookForThis}
              onEdit={onEdit}
              onQuantityChange={onQuantityChange}
              onPriceUpdate={onPriceUpdate}
              onAisleChange={onAisleChange}
              onUnitChange={onUnitChange}
              onToggleSplurge={onToggleSplurge}
              priceCompare={priceCompare}
              showButtonLabels={showButtonLabels}
              showCheckboxes={showCheckboxes}
              showPrices={showPrices}
              showQuantities={showQuantities}
              showIcons={showIcons}
              showAisles={showAisles}
              strikethroughCompleted={strikethroughCompleted}
              compactView={compactView}
              favorites={itemFavorites[(item.item_name || '').toLowerCase()]}
              onOpenFavorites={() => setFavItem(item)}
            />
          ))}
          {onGhostAdd && flatGhostIdx.length > 0 && (
            <>
              <div className="pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500 flex items-center gap-1">
                💡 Suggested — tap to add
              </div>
              {flatGhostIdx.map((gi) => (
                <GhostRow key={`ghost-${gi}`} ghost={ghosts[gi]} onAdd={onGhostAdd} />
              ))}
            </>
          )}
        </div>
      ) : (
        // Grouped by categories
        categories.map((category) => (
          <div key={category}>
            <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide mb-3 flex items-center">
              <span className="text-2xl mr-2">{groupedItems[category].icon}</span>
              {category}
              <span className="ml-2 text-xs text-gray-500 dark:text-gray-400 normal-case">
                ({groupedItems[category].items.length} items)
              </span>
            </h4>
            <div className="space-y-2">
              {groupedItems[category].items
                .filter(item => !hideCompleted || !item.is_checked)
                .map((item) => (
                <ItemCard 
                  key={item.id} 
                  item={item} 
                  onToggleCheck={onToggleCheck}
                  onDelete={onDelete}
                  onCopyMove={onCopyMove}
                  triggerAnimation={triggerAnimation}
                  isNextItem={item.id === nextItemId}
                  onOpenEdit={openEditPanel}
                  onQuickIcon={openIconPicker}
                  setEditingItem={setEditingItem}
                  setShowEditModal={setShowEditModal}
                  storeName={storeName}
                  setNoteItem={setNoteItem}
                  setNoteText={setNoteText}
                  onEdit={onEdit}
                  onLookForThis={onLookForThis}
                  onQuantityChange={onQuantityChange}
                  onPriceUpdate={onPriceUpdate}
                  onAisleChange={onAisleChange}
                  onUnitChange={onUnitChange}
                  onToggleSplurge={onToggleSplurge}
                  priceCompare={priceCompare}
                  showButtonLabels={showButtonLabels}
                  showCheckboxes={showCheckboxes}
                  showPrices={showPrices}
                  showQuantities={showQuantities}
                  showIcons={showIcons}
                  showAisles={showAisles}
                  strikethroughCompleted={strikethroughCompleted}
                  compactView={compactView}
                  favorites={itemFavorites[(item.item_name || '').toLowerCase()]}
                  onOpenFavorites={() => setFavItem(item)}
                />
              ))}
              {onGhostAdd && (ghostsByCat[category] || []).slice(0, 2).map((gi) => (
                <GhostRow key={`ghost-${gi}`} ghost={ghosts[gi]} onAdd={onGhostAdd} />
              ))}
            </div>
          </div>
        ))
      )}
      {onGhostAdd && !(hideCategories || !showCategories) && trailingGhostIdx.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3 flex items-center">
            <span className="text-2xl mr-2">💡</span>
            Suggested
            <span className="ml-2 text-xs text-gray-500 dark:text-gray-400 normal-case">
              ({trailingGhostIdx.length} item{trailingGhostIdx.length === 1 ? '' : 's'})
            </span>
          </h4>
          <div className="space-y-2">
            {trailingGhostIdx.map((gi) => (
              <GhostRow key={`ghost-${gi}`} ghost={ghosts[gi]} onAdd={onGhostAdd} />
            ))}
          </div>
        </div>
      )}
    </div>

    {/* Quick icon picker — click an item's icon to swap it fast */}
    {iconPickTarget && (
      <QuickIconPicker
        item={iconPickTarget.item}
        anchor={iconPickTarget.anchor}
        currentIcon={iconPickTarget.item.item_icon}
        onSelect={(icon) => {
          (iconPickTarget.item.ids || [iconPickTarget.item.id]).forEach((id) => {
            if (onEdit) onEdit({ ...iconPickTarget.item, id, item_icon: icon });
          });
          setIconPickTarget(null);
        }}
        onClose={() => setIconPickTarget(null)}
      />
    )}

    {/* Edit Item Modal */}
    <CustomEditPanel
      item={editingItem}
      anchor={editAnchor}
      isOpen={showEditModal}
      onClose={() => {
        setShowEditModal(false);
        setEditingItem(null);
      }}
      onSave={(updatedItem) => {
        if (onEdit) {
          // Update all instances of this item
          updatedItem.ids.forEach(id => {
            onEdit({ ...updatedItem, id });
          });
        }
        setShowEditModal(false);
        setEditingItem(null);
      }}
    />

    {/* Note Modal */}
    {noteItem && (
      <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/10 p-4">
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-md w-full p-6">
          <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <FileText className="w-6 h-6" />
            Note: {noteItem.item_name}
          </h3>
          <textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            className="w-full p-3 border-2 border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white resize-none"
            rows="4"
            placeholder="e.g., Get organic, Check expiration date, etc."
            autoFocus
          />
          <div className="flex gap-3 mt-4">
            <button
              onClick={() => {
                if (onEdit) {
                  noteItem.ids.forEach(id => {
                    onEdit({ ...noteItem, id, notes: noteText });
                  });
                }
                setNoteItem(null);
                setNoteText('');
              }}
              className="flex-1 bg-teal-500 hover:bg-teal-600 text-white font-semibold py-2 px-4 rounded-lg transition-colors"
            >
              Save Note
            </button>
            <button
              onClick={() => {
                setNoteItem(null);
                setNoteText('');
              }}
              className="flex-1 bg-gray-300 hover:bg-gray-400 dark:bg-gray-600 dark:hover:bg-gray-500 text-gray-900 dark:text-white font-semibold py-2 px-4 rounded-lg transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
      </Portal>
    )}

    {/* Whose favorite? — household member marks for this item */}
    {favItem && (
      <FavoritePicker
        entityName={favItem.item_name}
        onClose={() => setFavItem(null)}
      />
    )}
    </>
  );
};

// Separate ItemCard component for reusability
// Action button with an optional named label under the icon
const ActionButton = ({ onClick, className, title, label, icon: Icon, showLabel }) => (
  <button onClick={onClick} className={`${className} flex flex-col items-center`} title={title}>
    <Icon className="w-5 h-5" />
    {showLabel && (
      <span className="text-[10px] leading-none mt-0.5 font-medium">{label}</span>
    )}
  </button>
);

// Inline cross-store price badge — shows the cheapest known price for an item,
// highlights when it's a sale or beats the price recorded on the list item.
const StorePriceBadge = ({ itemName, currentPrice, priceCompare }) => {
  const rows = priceCompare?.[(itemName || '').toLowerCase()];
  if (!rows?.length) return null;

  const best = rows.reduce((a, b) => {
    const pa = a.sale_price ?? a.price;
    const pb = b.sale_price ?? b.price;
    return pa <= pb ? a : b;
  });
  const bestPrice = best.sale_price ?? best.price;
  if (bestPrice == null) return null;

  const cur = parseFloat(currentPrice);
  const hasCurrent = Number.isFinite(cur) && cur > 0;
  // Only surface the badge when it says something useful: a sale, or cheaper elsewhere
  if (hasCurrent && bestPrice >= cur && !best.on_sale) return null;
  const save = hasCurrent && bestPrice < cur ? cur - bestPrice : null;

  const tip = rows
    .map(r => `${r.store_name}: $${(r.sale_price ?? r.price).toFixed(2)}${r.on_sale ? ' (sale)' : ''}`)
    .join('\n');

  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300"
      title={tip}
    >
      <Tag className="w-3 h-3" />
      ${bestPrice.toFixed(2)} @ {best.store_name}
      {best.on_sale && ' · sale'}
      {save != null && ` −$${save.toFixed(2)}`}
    </span>
  );
};

const ItemCard = ({ item, onToggleCheck, onDelete, onCopyMove, triggerAnimation, isNextItem, setEditingItem, setShowEditModal, storeName, setNoteItem, setNoteText, onLookForThis, onEdit, onQuantityChange, priceCompare, showButtonLabels, favorites, onOpenFavorites, onOpenEdit, onQuickIcon, onPriceUpdate, onAisleChange, onUnitChange, onToggleSplurge }) => {
  const [catAnchor, setCatAnchor] = useState(null); // anchor for animated category popup
  const [unitAnchor, setUnitAnchor] = useState(null); // anchor for the quick unit popup

  const openCategoryPicker = (e) => {
    e.stopPropagation();
    const r = e.currentTarget?.getBoundingClientRect?.();
    setCatAnchor(r ? { cx: r.left + r.width / 2, top: r.top, bottom: r.bottom } : null);
  };

  const applyCategory = (name) => {
    if (!onEdit) return;
    (item.ids || [item.id]).forEach((id) => {
      onEdit({ ...item, id, category: name, category_name: name, category_icon: getCategoryIcon(name) });
    });
    playSound('pop');
  };
  const [checkAnimKey, setCheckAnimKey] = useState(0);
  const [inventoryCheck, setInventoryCheck] = useState(null);
  const [smartSuggestion, setSmartSuggestion] = useState(null);
  const [showSuggestion, setShowSuggestion] = useState(true);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showPricePad, setShowPricePad] = useState(false);
  const [padPrice, setPadPrice] = useState('');
  const [aisleAnchor, setAisleAnchor] = useState(null);
  const isMobile = useIsMobile();
  const itemRef = useRef(null);
  const iconRef = useRef(null);

  const openPricePad = (e) => {
    e.stopPropagation();
    setPadPrice(item.price != null ? String(item.price) : '');
    setShowPricePad(true);
  };

  const savePricePad = async () => {
    const parsed = parseFloat(padPrice);
    const price = !isNaN(parsed) && parsed >= 0 ? parsed : 0;
    setShowPricePad(false);
    if (onPriceUpdate) await onPriceUpdate(item, price);
  };

  // DB returns quantity as "1.00" — must be a number for +/- to work
  const itemQty = parseFloat(item.totalQuantity) || 1;
  const singleItem = { ...item, id: item.ids ? item.ids[0] : item.id };
  const adjustQuantity = (delta) => {
    if (onQuantityChange) {
      onQuantityChange(singleItem, delta);
    } else if (onEdit) {
      onEdit({ ...singleItem, quantity: Math.max(1, itemQty + delta) });
    }
  };
  
  // Get aisle information — manually-set DB aisle wins, then the static
  // store-layout guess is shown as an unconfirmed estimate ("Aisle 4?")
  const category = canonicalizeCategory(item.category_name || item.category);
  const aisle = storeName ? getAisleForCategory(storeName, category) : null;
  const dbAisle = item.aisle != null && item.aisle !== '' ? parseInt(item.aisle, 10) : null;
  
  // Check if item exists in inventory and get smart suggestions
  useEffect(() => {
    const checkInventoryAndSuggestions = async () => {
      const token = localStorage.getItem('token');
      if (!token) {
        console.warn('No auth token, skipping inventory check');
        return;
      }

      try {
        // Check inventory
        const inventoryResponse = await fetch('/api/inventory/check-inventory', {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          credentials: 'include',
          body: JSON.stringify({ itemName: item.item_name })
        });
        
        if (inventoryResponse.ok) {
          const data = await inventoryResponse.json();
          if (data.hasItem) {
            setInventoryCheck(data);
          }
        } else if (inventoryResponse.status === 401) {
          console.warn('Auth token expired, skipping inventory check');
          return;
        }

        // Get smart reorder suggestion
        const suggestionResponse = await fetch(`/api/inventory/smart-suggestion/${encodeURIComponent(item.item_name)}`, {
          headers: {
            'Authorization': `Bearer ${token}`
          },
          credentials: 'include'
        });
        
        if (suggestionResponse.ok) {
          const data = await suggestionResponse.json();
          if (data.hasSuggestion && data.purchaseCount >= 2) {
            setSmartSuggestion(data);
          }
        }
      } catch (error) {
        // Silently fail to prevent console spam
        if (error.message !== 'Failed to fetch') {
          console.error('Error checking inventory:', error);
        }
      }
    };
    
    if (!item.is_checked) {
      checkInventoryAndSuggestions();
    }
  }, [item.item_name, item.is_checked]);
  
  const openAislePicker = (e) => {
    e.stopPropagation();
    const r = e.currentTarget?.getBoundingClientRect?.();
    setAisleAnchor(r ? { cx: r.left + r.width / 2, top: r.top, bottom: r.bottom } : null);
  };

  const applyAisle = async (aisleNum, aisleName) => {
    // Report to MDL for learning — needs a store to attach the report to
    if (storeName) {
      reportAisle({
        itemName: item.item_name,
        aisleNumber: aisleNum,
        storeId: storeName,
        wasCorrect: null,
        category
      });
    }
    // Persist on every row in the group, then let the parent reload
    if (onAisleChange) {
      await onAisleChange(item, aisleNum, aisleName || null);
    } else {
      item.aisle = aisleNum;
      item.aisle_name = aisleName || null;
    }
    playSound('success');
  };

  const clearAisle = async () => {
    if (onAisleChange) {
      await onAisleChange(item, null, null);
    } else {
      item.aisle = null;
      item.aisle_name = null;
    }
  };

  const openUnitPicker = (e) => {
    e.stopPropagation();
    const r = e.currentTarget?.getBoundingClientRect?.();
    setUnitAnchor(r ? { cx: r.left + r.width / 2, top: r.top, bottom: r.bottom } : null);
  };

  const applyUnit = async (unit) => {
    if (onUnitChange) await onUnitChange(item, unit);
    else item.unit = unit;
  };

  const clearUnit = async () => {
    if (onUnitChange) await onUnitChange(item, '');
    else item.unit = '';
  };
  
  const handleSuggestionAction = async (action) => {
    switch (action) {
      case 'remove':
        // Remove item from shopping list
        await onDelete(item);
        break;
      case 'keep':
        // Keep item, hide suggestion
        setShowSuggestion(false);
        break;
      default:
        break;
    }
  };
  
  const handleCheck = () => {
    // Trigger animation from the icon's position when checking
    if (!item.is_checked && triggerAnimation && iconRef.current) {
      triggerAnimation(item, iconRef.current);
      playSound('pop'); // Play pop sound when item flies to cart
    }
    // Trigger checkbox animation
    setCheckAnimKey(prev => prev + 1);
    onToggleCheck(item);
  };

  // Right-click / long-press context menu actions
  const contextMenuItems = [
    { icon: Check, label: item.is_checked ? 'Uncheck item' : 'Check off', onClick: handleCheck },
    ...(onToggleSplurge
      ? [{ icon: Sparkles, label: item.is_splurge ? 'Remove splurge mark' : 'Mark as splurge', color: 'text-rose-500', onClick: () => onToggleSplurge(item) }]
      : []),
    { icon: Edit2, label: 'Edit', onClick: () => onOpenEdit(item) },
    { icon: FileText, label: 'Add note', onClick: () => { setNoteItem(item); setNoteText(item.notes || ''); } },
    ...(onLookForThis && !item.is_checked
      ? [{ icon: Eye, label: 'Look for this', onClick: () => onLookForThis(item) }]
      : []),
    ...(onCopyMove
      ? [{ icon: Copy, label: 'Copy / move to list', onClick: () => onCopyMove(item) }]
      : []),
    ...(onOpenFavorites
      ? [{ icon: Heart, label: 'Whose favorite?', color: 'text-pink-500', onClick: () => onOpenFavorites(item) }]
      : []),
    { separator: true },
    { icon: Trash2, label: 'Delete', color: 'text-red-500', onClick: () => { (item.ids || [item.id]).forEach(id => onDelete(id)); } },
  ];

  return (
    <div className="space-y-2">
      {/* Already Have It Tooltip - DISABLED (component doesn't exist) */}
      {/* {inventoryCheck && showSuggestion && !item.is_checked && (
        <SmartSuggestionTooltip
          type="already-have"
          item={{ name: item.item_name }}
          inventoryData={{
            location: inventoryCheck.location,
            quantity: inventoryCheck.quantity,
            unit: inventoryCheck.unit,
            expiresIn: inventoryCheck.expiresIn
          }}
          onAction={handleSuggestionAction}
          onDismiss={() => setShowSuggestion(false)}
        />
      )} */}

      {/* Smart Reorder Suggestion Tooltip - DISABLED (component doesn't exist) */}
      {/* {!inventoryCheck && smartSuggestion && showSuggestion && !item.is_checked && (
        <SmartSuggestionTooltip
          type="smart-reorder"
          item={{ name: item.item_name }}
          inventoryData={{
            avgDays: smartSuggestion.avgDays,
            suggestedAmount: smartSuggestion.suggestedAmount,
            unit: smartSuggestion.unit
          }}
          onAction={(action, amount) => {
            if (action === 'add-suggested') {
              // Update item quantity
              console.log(`Suggested adding ${amount} ${smartSuggestion.unit}`);
            }
            setShowSuggestion(false);
          }}
          onDismiss={() => setShowSuggestion(false)}
        />
      )} */}
      
      {/* Item Card — context menu + (mobile) swipe-to-reveal actions */}
      <CustomContextMenu items={contextMenuItems} trigger="both">
        <CustomSwipeActions
          disabled={!isMobile}
          leftActions={[
            { icon: Edit2, color: 'bg-blue-500', bgColor: 'rgba(59, 130, 246, 1)',
              onClick: () => onOpenEdit(item) },
            { icon: FileText, color: 'bg-teal-500', bgColor: 'rgba(20, 184, 166, 1)',
              onClick: () => { setNoteItem(item); setNoteText(item.notes || ''); } },
            onToggleSplurge && { icon: Sparkles, color: 'bg-rose-500', bgColor: 'rgba(244, 63, 94, 1)',
              onClick: () => onToggleSplurge(item) },
          ].filter(Boolean)}
          rightActions={[
            onCopyMove && { icon: Copy, color: 'bg-green-500', bgColor: 'rgba(34, 197, 94, 1)',
              onClick: () => onCopyMove(item) },
            { icon: Trash2, color: 'bg-red-500', bgColor: 'rgba(239, 68, 68, 1)',
              onClick: () => (item.ids || [item.id]).forEach(id => onDelete(id)) },
          ].filter(Boolean)}
        >
              <div
                ref={itemRef}
                id={`item-${item.ids ? item.ids[0] : item.id}`}
                key={item.id}
                className={`relative flex items-center justify-between p-3 rounded-lg border transition-all ${
                  item.is_checked
                    ? 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                    : item.is_splurge
                    ? 'bg-rose-50 dark:bg-rose-900/20 border-2 border-rose-300 dark:border-rose-500/60 shadow-md shadow-rose-100 dark:shadow-rose-900/40'
                    : isNextItem
                    ? 'bg-green-50 dark:bg-green-900/20 border-2 border-green-400 dark:border-green-500 shadow-lg shadow-green-200 dark:shadow-green-900/50'
                    : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 hover:border-primary-300 dark:hover:border-primary-500'
                }`}
              >
                {/* Quick remove — corner X. Full delete also lives in the
                    action row and the right-click / long-press menu. */}
                <button
                  onClick={() => (item.ids || [item.id]).forEach(id => onDelete(id))}
                  className="absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center text-gray-300 dark:text-gray-600 hover:text-white hover:bg-red-500 transition-colors"
                  title="Remove item"
                >
                  <X className="w-3.5 h-3.5" />
                </button>

                <div className="flex items-center flex-1">
                  <motion.button
                    key={checkAnimKey}
                    data-item-checkbox={item.id}
                    onClick={handleCheck}
                    title={item.is_checked ? 'Uncheck item' : 'Check off'}
                    whileTap={{ scale: 0.85 }}
                    animate={item.is_checked ? { 
                      scale: [1, 1.3, 0.95, 1.05, 1],
                      rotate: [0, -10, 10, -5, 0]
                    } : { scale: 1 }}
                    transition={{ 
                      duration: 0.5,
                      ease: "easeOut"
                    }}
                    className={`w-6 h-6 rounded border-2 flex items-center justify-center mr-3 transition-colors ${
                      item.is_checked
                        ? 'bg-primary-600 border-primary-600'
                        : 'border-gray-300 dark:border-gray-500 hover:border-primary-500 dark:hover:border-primary-400'
                    }`}
                  >
                    {item.is_checked && (
                      <motion.div
                        initial={{ scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ 
                          type: "spring",
                          stiffness: 500,
                          damping: 15
                        }}
                      >
                        <Check className="w-4 h-4 text-white" />
                      </motion.div>
                    )}
                  </motion.button>
                  
                  {/* Icon */}
                  <div
                    ref={iconRef}
                    className="tap-target text-2xl mr-2 relative cursor-pointer"
                    onClick={(e) => { e.stopPropagation(); if (onQuickIcon) onQuickIcon(item, e); }}
                    title="Click to change icon"
                  >
                    <ItemIcon icon={item.item_icon} fallback={detectIcon(item.item_name)} />
                    {!item.item_icon && (
                      <Sparkles className="absolute -top-1 -right-1 w-3 h-3 text-yellow-500 animate-pulse" />
                    )}
                  </div>

                  <div className="flex-1">
                    <p
                      className={`font-medium flex items-center flex-wrap gap-2 ${
                        item.is_checked ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'
                      }`}
                    >
                      <span>{item.item_name}</span>
                      {favorites?.length > 0 && (
                        <span className="inline-flex items-center -space-x-1" title={
                          favorites.map(f => `${f.member_name || 'Household'}: ${f.preference}`).join('\n')
                        }>
                          {favorites.slice(0, 3).map((f) => (
                            <span key={f.id} className="text-sm">
                              {f.avatar_emoji || '👤'}{f.preference === 'favorite' ? '❤️' : f.preference === 'hated' ? '🚫' : ''}
                            </span>
                          ))}
                        </span>
                      )}
                      {item.count > 1 && (
                        <span className="px-2 py-0.5 bg-primary-100 dark:bg-primary-900 text-primary-700 dark:text-primary-300 text-xs font-bold rounded-full">
                          x{formatQuantityPlain(item.count)}
                        </span>
                      )}
                      {/* Pantry Status Badge + on-hand count from Home Inventory */}
                      {inventoryCheck && !item.is_checked && (
                        <>
                          <span className={`px-2 py-0.5 text-xs font-semibold rounded-full flex items-center gap-1 ${
                            inventoryCheck.isExpired
                              ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300'
                              : inventoryCheck.isExpiringSoon
                              ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300'
                              : 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
                          }`}>
                            {inventoryCheck.isExpired ? '🔴 Expired' : inventoryCheck.isExpiringSoon ? '🟠 Expiring Soon' : '🟢 In Stock'}
                          </span>
                          {inventoryCheck.quantity != null && (
                            <span
                              className="px-1.5 py-0.5 text-xs font-bold rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                              title={`You have ${formatQuantityPlain(inventoryCheck.quantity)}${inventoryCheck.unit ? ` ${inventoryCheck.unit}` : ''} in ${inventoryCheck.location || 'home inventory'}`}
                            >
                              ×{formatQuantityPlain(inventoryCheck.quantity)}{inventoryCheck.unit ? ` ${inventoryCheck.unit}` : ''}
                            </span>
                          )}
                        </>
                      )}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      {(onQuantityChange || onEdit) && item.count === 1 ? (
                        <QuantityStepper
                          value={itemQty}
                          unit={item.unit}
                          itemName={item.item_name}
                          onAdjust={adjustQuantity}
                          onUnitClick={onUnitChange ? openUnitPicker : undefined}
                        />
                      ) : (
                        <span className="text-sm text-gray-500 dark:text-gray-400">
                          {formatQuantityPlain(itemQty)}{' '}
                          {onUnitChange ? (
                            <button
                              type="button"
                              onClick={openUnitPicker}
                              title={item.unit ? 'Tap to change unit' : 'No unit set — tap to set one'}
                              className={item.unit
                                ? 'px-1 rounded hover:bg-primary-100 dark:hover:bg-primary-900/40 hover:text-primary-600 dark:hover:text-primary-300 transition-colors'
                                : 'px-1 rounded border-b border-dashed border-gray-300 dark:border-gray-600 italic text-gray-400 dark:text-gray-500 hover:text-primary-500 hover:border-primary-400 transition-colors'}
                            >
                              {item.unit || 'unit?'}
                            </button>
                          ) : item.unit}
                        </span>
                      )}
                      {item.totalPrice > 0 && (
                        onPriceUpdate ? (
                          <button
                            type="button"
                            onClick={openPricePad}
                            title="Tap to edit price"
                            className="px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full text-sm font-bold cursor-pointer hover:bg-green-200 dark:hover:bg-green-800/50 active:scale-95 transition-all"
                          >
                            ${item.totalPrice.toFixed(2)}
                          </button>
                        ) : (
                          <span className="px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full text-sm font-bold">
                            ${item.totalPrice.toFixed(2)}
                          </span>
                        )
                      )}
                      {item.added_at && (
                        <span
                          className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700/60 text-gray-500 dark:text-gray-400 rounded-full text-[10px] font-medium"
                          title={`Added ${new Date(item.added_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}${item.added_by_name ? ` by ${item.added_by_name}` : ''}`}
                        >
                          {new Date(item.added_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                          {item.added_by_name ? ` · ${item.added_by_name}` : ''}
                        </span>
                      )}
                      <StorePriceBadge
                        itemName={item.item_name}
                        currentPrice={item.price}
                        priceCompare={priceCompare}
                      />
                      {/* Category chip — opens the animated quick-change popup */}
                      <button
                        type="button"
                        onClick={openCategoryPicker}
                        title="Change category"
                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 rounded-full text-xs font-semibold cursor-pointer hover:bg-amber-200 dark:hover:bg-amber-800/40 transition-colors"
                      >
                        {getCategoryIcon(category)} {category}
                      </button>
                      {dbAisle != null ? (
                        <button
                          type="button"
                          onClick={openAislePicker}
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-gradient-to-b from-blue-100 to-blue-200/80 dark:from-blue-900/40 dark:to-blue-900/25 text-blue-700 dark:text-blue-300 rounded-full text-xs font-semibold cursor-pointer border border-blue-200 dark:border-blue-800 shadow-[0_1px_0_rgb(191_219_254/0.9)] dark:shadow-[0_1px_0_rgb(30_58_138/0.6)] hover:-translate-y-px hover:shadow-[0_2px_0_rgb(191_219_254/0.9)] active:translate-y-px active:shadow-none transition-all"
                          title={`Aisle ${dbAisle}${item.aisle_name ? ` (${item.aisle_name})` : ''} — tap to change`}
                        >
                          <MapPin className="w-3 h-3" />
                          Aisle {dbAisle}
                          {item.aisle_name && (
                            <span className="max-w-[8rem] truncate font-normal text-blue-600/80 dark:text-blue-300/80">· {item.aisle_name}</span>
                          )}
                        </button>
                      ) : aisle ? (
                        <button
                          type="button"
                          onClick={openAislePicker}
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50/70 dark:bg-blue-900/20 text-blue-500 dark:text-blue-400 rounded-full text-xs font-medium cursor-pointer border border-dashed border-blue-300 dark:border-blue-700 hover:bg-blue-100 dark:hover:bg-blue-900/40 active:scale-95 transition-all"
                          title={`Estimated aisle ${aisle.number}${aisle.name ? ` (${aisle.name})` : ''} from store layout — tap to confirm or change`}
                        >
                          <MapPin className="w-3 h-3" />
                          Aisle {aisle.number}?
                          {aisle.name && (
                            <span className="max-w-[8rem] truncate text-blue-400 dark:text-blue-500">· {aisle.name}</span>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={openAislePicker}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-gray-500 dark:text-gray-400 rounded-full text-xs font-medium border border-dashed border-gray-300 dark:border-gray-600 hover:border-blue-300 hover:text-blue-600 dark:hover:border-blue-700 dark:hover:text-blue-400 active:scale-95 transition-all"
                          title="Set the aisle for this item"
                        >
                          <MapPin className="w-3 h-3" />
                          + Aisle
                        </button>
                      )}
                    </div>
                    {/* Show notes if present */}
                    {item.notes && (
                      <div className="mt-2 p-2 bg-yellow-50 dark:bg-yellow-900/20 border-l-2 border-yellow-400 dark:border-yellow-600 rounded">
                        <p className="text-sm text-gray-700 dark:text-gray-300 flex items-start">
                          <Smile className="w-4 h-4 mr-1.5 mt-0.5 text-yellow-600 dark:text-yellow-400 flex-shrink-0" />
                          <span className="italic">{item.notes}</span>
                        </p>
                      </div>
                    )}
                  </div>
                </div>
                
                {/* Desktop: full action row — centered so the corner X
                    and the row don't collide */}
                <div className="hidden sm:flex items-center space-x-2">
                  <ActionButton
                    onClick={() => {
                      onOpenEdit(item);
                      /* anchored near the clicked button via focused element */
                    }}
                    className="text-blue-500 hover:text-blue-700 dark:hover:text-blue-400 transition-colors"
                    title="Edit item"
                    label="Edit"
                    icon={Edit2}
                    showLabel={showButtonLabels}
                  />
                  <ActionButton
                    onClick={() => {
                      setNoteItem(item);
                      setNoteText(item.notes || '');
                    }}
                    className={`transition-colors ${
                      item.notes 
                        ? 'text-teal-600 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300' 
                        : 'text-gray-400 hover:text-teal-600 dark:hover:text-teal-400'
                    }`}
                    title={item.notes ? `Note: ${item.notes}` : 'Add note'}
                    label="Note"
                    icon={FileText}
                    showLabel={showButtonLabels}
                  />
                  {onLookForThis && !item.is_checked && (
                    <ActionButton
                      onClick={() => onLookForThis(item)}
                      className="text-purple-500 hover:text-purple-700 dark:hover:text-purple-400 transition-colors"
                      title="Look for this item"
                      label="Find"
                      icon={Eye}
                      showLabel={showButtonLabels}
                    />
                  )}
                  {onCopyMove && (
                    <ActionButton
                      onClick={() => onCopyMove(item)}
                      className="text-green-500 hover:text-green-700 dark:hover:text-green-400 transition-colors"
                      title="Copy/Move to another list"
                      label="Move"
                      icon={Copy}
                      showLabel={showButtonLabels}
                    />
                  )}
                  <ActionButton
                    onClick={() => {
                      // Delete all instances of this item
                      item.ids.forEach(id => onDelete(id));
                    }}
                    className="text-red-500 hover:text-red-700 dark:hover:text-red-400 transition-colors"
                    title="Delete item"
                    label="Delete"
                    icon={Trash2}
                    showLabel={showButtonLabels}
                  />
                </div>

                {/* Mobile: ⋮ opens a bottom-sheet action menu */}
                <div className="sm:hidden relative flex-shrink-0">
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setShowMobileMenu(v => !v); }}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                    title="Item actions"
                  >
                    <MoreVertical className="w-5 h-5" />
                  </button>
                  {showMobileMenu && (
                    <Portal>
                      <div className="fixed inset-0 z-[70] bg-black/20" onClick={() => setShowMobileMenu(false)} />
                      <motion.div
                        initial={{ opacity: 0, y: 60 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 60 }}
                        transition={{ type: 'spring', damping: 22, stiffness: 320 }}
                        className="fixed inset-x-0 bottom-0 z-[71] bg-white dark:bg-gray-800 rounded-t-2xl border-t border-gray-200 dark:border-gray-700 shadow-2xl max-h-[72vh] overflow-y-auto custom-scrollbar"
                      >
                        <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-gray-300 dark:bg-gray-600" />
                        <div className="px-4 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400 truncate border-b border-gray-100 dark:border-gray-700 flex items-center gap-2">
                          <ItemIcon icon={item.item_icon || item.item_image} fallback="🛒" emojiClass="text-base" imgClass="w-5 h-5 rounded object-cover" />
                          {item.item_name}
                        </div>
                        {item.count === 1 && (onQuantityChange || onEdit) && (
                          <div className="flex items-center justify-between px-4 py-2 border-b border-gray-100 dark:border-gray-700">
                            <QuantityStepper
                              value={itemQty}
                              unit={item.unit}
                              itemName={item.item_name}
                              onAdjust={adjustQuantity}
                              size="lg"
                              className="w-full justify-between text-gray-800 dark:text-gray-200 font-semibold"
                              onUnitClick={onUnitChange ? openUnitPicker : undefined}
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => { setShowMobileMenu(false); onOpenEdit(item); }}
                          className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-100 dark:active:bg-gray-700"
                        >
                          <Edit2 className="w-5 h-5 text-blue-500" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => { setShowMobileMenu(false); setNoteItem(item); setNoteText(item.notes || ''); }}
                          className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-100 dark:active:bg-gray-700"
                        >
                          <FileText className="w-5 h-5 text-teal-500" /> Note
                        </button>
                        {onPriceUpdate && (
                          <button
                            type="button"
                            onClick={(e) => { setShowMobileMenu(false); openPricePad(e); }}
                            className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-100 dark:active:bg-gray-700"
                          >
                            <Tag className="w-5 h-5 text-green-500" /> Set price
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => { setShowMobileMenu(false); openAislePicker(e); }}
                          className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-100 dark:active:bg-gray-700"
                        >
                          <MapPin className="w-5 h-5 text-blue-500" /> Set aisle
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { setShowMobileMenu(false); openCategoryPicker(e); }}
                          className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-100 dark:active:bg-gray-700"
                        >
                          <span className="w-5 h-5 flex items-center justify-center text-amber-500 text-base leading-none">{getCategoryIcon(category)}</span> Category
                        </button>
                        {onUnitChange && (
                          <button
                            type="button"
                            onClick={(e) => { setShowMobileMenu(false); openUnitPicker(e); }}
                            className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-100 dark:active:bg-gray-700"
                          >
                            <Scale className="w-5 h-5 text-cyan-500" /> Unit{item.unit ? `: ${item.unit}` : ''}
                          </button>
                        )}
                        {onLookForThis && !item.is_checked && (
                          <button
                            type="button"
                            onClick={() => { setShowMobileMenu(false); onLookForThis(item); }}
                            className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-100 dark:active:bg-gray-700"
                          >
                            <Eye className="w-5 h-5 text-purple-500" /> Find
                          </button>
                        )}
                        {onCopyMove && (
                          <button
                            type="button"
                            onClick={() => { setShowMobileMenu(false); onCopyMove(item); }}
                            className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-100 dark:active:bg-gray-700"
                          >
                            <Copy className="w-5 h-5 text-green-500" /> Move
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => { setShowMobileMenu(false); item.ids.forEach(id => onDelete(id)); }}
                          className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 active:bg-red-50 dark:active:bg-red-900/20"
                        >
                          <Trash2 className="w-5 h-5" /> Delete
                        </button>
                        <div className="h-[env(safe-area-inset-bottom)]" />
                      </motion.div>
                    </Portal>
                  )}
                </div>
              </div>
        </CustomSwipeActions>
      </CustomContextMenu>

      {catAnchor !== null && (
        <QuickCategoryPicker
          itemName={item.item_name}
          currentCategory={category}
          anchor={catAnchor}
          onSelect={applyCategory}
          onClose={() => setCatAnchor(null)}
        />
      )}

      {aisleAnchor !== null && (
        <QuickAislePicker
          itemName={item.item_name}
          currentAisle={dbAisle}
          currentAisleName={item.aisle_name}
          storeName={storeName}
          anchor={aisleAnchor}
          onSelect={applyAisle}
          onClear={clearAisle}
          onClose={() => setAisleAnchor(null)}
        />
      )}

      {unitAnchor !== null && (
        <QuickUnitPicker
          itemName={item.item_name}
          currentUnit={item.unit}
          anchor={unitAnchor}
          onSelect={applyUnit}
          onClear={clearUnit}
          onClose={() => setUnitAnchor(null)}
        />
      )}

      {/* Price badge numpad — mobile docks bottom, desktop/tablet centered */}
      {showPricePad && (
        <Portal>
          <>
            <div className="fixed inset-0 z-[100] bg-black/10" onClick={() => setShowPricePad(false)} />
            <div className={isMobile
              ? 'fixed bottom-0 left-0 right-0 z-[101]'
              : 'fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[101]'}>
              <CustomNumberPad
                value={padPrice}
                onChange={setPadPrice}
                device={isMobile ? 'mobile' : 'desktop'}
                onSave={savePricePad}
                onCancel={() => setShowPricePad(false)}
                maxDigits={6}
              />
            </div>
          </>
        </Portal>
      )}
    </div>
  );
};

export default ItemList;
