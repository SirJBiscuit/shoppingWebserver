import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useCartAnimation } from '../contexts/CartAnimationContext';
import { useOptimization } from '../contexts/OptimizationContext';
import { useEditor } from '../contexts/EditorContext';
import { motion, AnimatePresence, Reorder } from 'framer-motion';
import { DragDropContext, Draggable } from '@hello-pangea/dnd';
import {
  ShoppingCart, LogOut, Plus, Search, Trash2, Check, CheckCircle, Edit2, X,
  AlertCircle, TrendingUp, Package, DollarSign, ChefHat, Settings, 
  ArrowUpDown, Calendar, BarChart3, Scan, Share2, Mic, History, Eye, EyeOff, 
  StickyNote, Store, ChevronDown, ChevronUp, Save, ArrowRight, FileText, Zap, 
  MapPin, List, Wand2, Grid, RefreshCw, MoreVertical, FlaskConical
} from 'lucide-react';
import EditorToolbar from '../components/editor/EditorToolbar';
import EditorOverlay, { EditorModeIndicator, EditableContainer } from '../components/editor/EditorOverlay';
import PropertiesPanel from '../components/editor/PropertiesPanel';
import ItemList from '../components/ItemList';
import LabList from './LabList';
import StoreUsuals from '../components/StoreUsuals';
import SmartSuggestions from '../components/SmartSuggestions';
import PantryQuickView from '../components/PantryQuickView';
import ShoppingListRecipes from '../components/ShoppingListRecipes';
import ThemeToggle from '../components/ThemeToggle';
import PageTransition from '../components/PageTransition';
import AnimatedCart from '../components/AnimatedCart';
import BudgetTracker from '../components/BudgetTracker';
import FloatingButtons from '../components/FloatingButtons';
import { isImageIcon } from '../utils/iconUpload';
import NtfyPanel from '../components/NtfyPanel';
import ShareList from '../components/ShareList';
import LevelingSystem, { XP_REWARDS } from '../components/LevelingSystem';
import LevelUpModal from '../components/LevelUpModal';
import NotificationCenter from '../components/NotificationCenter';
import Onboarding from '../components/Onboarding';
import HelpButton from '../components/HelpButton';
import Sidebar from '../components/Sidebar';
import AutocompleteInput from '../components/AutocompleteInput';
import ItemShortcut from '../components/ItemShortcut';
import NewListModal from '../components/NewListModal';
import PriceLearningModal from '../components/PriceLearningModal';
import UpdateNotification from '../components/UpdateNotification';
import AisleConfigModal from '../components/AisleConfigModal';
import StoreManager from '../components/StoreManager';
import CopyItemModal from '../components/CopyItemModal';
import SaveTemplateModal from '../components/SaveTemplateModal';
import NextItemSuggestion from '../components/NextItemSuggestion';
import QuickCategoryPicker from '../components/QuickCategoryPicker';
import CustomPanel from '../components/CustomPanel';
import CustomEditPanel from '../components/CustomEditPanel';
import CustomNumberPad from '../components/CustomNumberPad';
import CustomNotification from '../components/CustomNotification';
import CacheRefreshButton from '../components/CacheRefreshButton';
import { useNotification } from '../hooks/useNotification';
import { useShoppingItems } from '../hooks/useShoppingList';
import Toast from '../components/Toast';
import { XPNotificationContainer, showXPNotification } from '../components/XPNotification';
import CustomSearchBar from '../components/CustomSearchBar';
import CustomDropdownList from '../components/CustomDropdownList';
import CustomSwipeActions from '../components/CustomSwipeActions';
import CustomContextMenu from '../components/CustomContextMenu';
import { useToast } from '../hooks/useToast';
import * as shoppingAPI from '../api/shopping';
import * as itemsAPI from '../api/items';
import * as suggestionsAPI from '../api/suggestions';
import inventoryAPI from '../services/inventoryAPI';
import * as categoriesAPI from '../api/categories';
import * as stagingAPI from '../api/staging';
import { detectCategory, estimatePrice, detectIcon, getCategoryIcon } from '../utils/categoryDetector';
import { sortItemsByStoreLayout, calculateEfficiency } from '../utils/cartPacking';
import { sortItemsByStoreAisle } from '../data/storeLayouts';
import { smartSortItems, getShoppingEfficiency } from '../utils/storeSorting';
import { learnIcon, getLearnedIcon, learnPrice, getLearnedPrice } from '../utils/userPreferences';
import { getAutocompleteSuggestions } from '../utils/autocomplete';
import RichNoteEditor from '../components/RichNoteEditor';
import Notepad from '../components/notepad/Notepad';
import { useContextMenu, oiRow, oiHeader, oiSep, oiSub } from '../overlay/OverlayInteractions';
import { useDeviceType } from '../hooks/useDeviceType';
import ConsoleViewer from '../components/ConsoleViewer';
import ChangelogViewer from '../components/ChangelogViewer';
import { useFeatureFlags } from '../context/FeatureFlagContext';
import CalculatorWidget from '../components/CalculatorWidget';
import HidableWidget from '../components/HidableWidget';
import AdminStatsStrip from '../components/admin/AdminStatsStrip';
import useHiddenWidgets from '../hooks/useHiddenWidgets';
import useWidgetOrder from '../hooks/useWidgetOrder';
import { useUnlocks, useMyUsage } from '../hooks/useLearningUnlocks';
import { WIDGETS, zoneDefaults, widgetLabels, widgetById } from '../widgets/widgetSchema';
import WidgetSettingsButton from '../components/widgets/WidgetSettingsButton';
import WidgetDrawer from '../components/widgets/WidgetDrawer';
import WorldTimeWidget from '../components/widgets/WorldTimeWidget';
import DealsWidget from '../components/widgets/DealsWidget';
import { trackWidget, track } from '../services/learning';
import StrictModeDroppable from '../components/StrictModeDroppable';
import WidgetChip from '../components/WidgetChip';
import useScrollSound from '../hooks/useScrollSound';
import { playSound } from '../utils/soundEffects';
import { savePreference, getPreference, trackItem, reportAisle } from '../api/mdl';
import { Portal } from '../utils/autoPlacement';

// SortableWidget — one Reorder.Item per sidebar widget. The drag is
// handle-only (dragListener off) so buttons/inputs inside widgets keep
// working; the grip lives in HidableWidget's top-left corner.
// Widget zones — the dashboard grid's two columns are independent
// droppables, so any widget can live in either. Default placements;
// useWidgetOrder merges the saved arrangement with these lists.
// Zones + labels derive from the widget registry — widgets/widgetSchema.js
// is the single place a widget registers (id, label, zone, adminOnly,
// settings schema). Adding a widget = one registry entry + a render case.
const DEFAULT_MAIN_WIDGETS = zoneDefaults('main');
const DEFAULT_SIDEBAR_WIDGETS = zoneDefaults('sidebar');
const ALL_WIDGET_IDS = WIDGETS.map((w) => w.id);
const WIDGET_LABELS = widgetLabels();

// DraggableWidget — one RBD <Draggable> per widget. The drag is
// handle-only via the grip in HidableWidget's top-left corner, so
// buttons/inputs inside widgets keep working. While dragging, the
// widget lifts (tilt + shadow); the arrow pad beside the grip offers
// click-to-move as a drag alternative (moves = which directions apply).
//
// renderClone is essential: framer-motion wrappers above this tree use
// CSS transforms, which break position:fixed on an in-place dragged
// element — producing a drag offset and killing edge auto-scroll.
// Rendering the drag copy inside a Portal at document.body escapes
// every transformed ancestor, so the clone tracks the cursor exactly.
const DraggableWidget = ({ id, index, label, hidden, onHide, onUnhide, onMove, moves, locked, onToggleLock, children }) => {
  const shell = (drag, snapshot) => (
    <div
      ref={drag.innerRef}
      {...drag.draggableProps}
      className={snapshot.isDragging ? 'z-[9990] rotate-[0.7deg] scale-[0.99] drop-shadow-2xl' : ''}
    >
      <HidableWidget
        id={id}
        label={label}
        hidden={hidden}
        onHide={onHide}
        onUnhide={onUnhide}
        dragHandleProps={drag.dragHandleProps}
        onMove={onMove}
        moves={moves}
        locked={locked}
        onToggleLock={onToggleLock}
        extraControls={widgetById(id)?.settings?.length ? <WidgetSettingsButton widgetId={id} /> : null}
      >
        {children}
      </HidableWidget>
    </div>
  );

  return (
    <Draggable
      draggableId={id}
      index={index}
      isDragDisabled={locked}
      renderClone={(drag, snapshot) => <Portal>{shell(drag, snapshot)}</Portal>}
    >
      {shell}
    </Draggable>
  );
};

const Dashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { isMobile, isTablet } = useDeviceType();
  const { triggerFlyingAnimation, triggerCheckmarkAnimation, clearAnimations } = useCartAnimation();
  const { optimizationMode, toggleOptimization } = useOptimization();
  const { isEditorActive, toggleEditor, selectWidget, selectedWidget, widgetProperties } = useEditor();
  const { hasFeature } = useFeatureFlags();
  const { isHidden, hide, unhide, unhideAll } = useHiddenWidgets();
  const { orderedIds: widgetOrder, reorder: reorderWidgets, resetOrder: resetWidgetOrder, isLocked: widgetLocked, toggleLock: toggleWidgetLock, hasSavedOrder } = useWidgetOrder();
  const sidebarOrder = widgetOrder('dashboard-sidebar', DEFAULT_SIDEBAR_WIDGETS, ALL_WIDGET_IDS);
  const mainOrder = widgetOrder('dashboard-main', DEFAULT_MAIN_WIDGETS, ALL_WIDGET_IDS);
  const [widgetDrawerOpen, setWidgetDrawerOpen] = useState(false);
  const unlocks = useUnlocks();
  const myUsage = useMyUsage();

  // session-rhythm unlock — one welcome-back toast when the gap since the
  // last learned event is long (12h+), so returning feels acknowledged.
  const welcomed = useRef(false);
  useEffect(() => {
    if (welcomed.current || !unlocks['session-rhythm'] || !myUsage?.lastSeen) return;
    welcomed.current = true;
    const gapH = (Date.now() - new Date(myUsage.lastSeen).getTime()) / 3600000;
    if (gapH >= 12) {
      const gap = gapH >= 48 ? `${Math.round(gapH / 24)} days` : `${Math.round(gapH)}h`;
      notifySuccess(`Welcome back — it's been ${gap}. ${myUsage.sessions30d} sessions this month.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocks, myUsage]);
  const addItemsChips = widgetOrder('additems-chips', [
    'shortcuts',
    ...(hasFeature('price_learning') ? ['learn-prices'] : []),
  ]);
  const dashboardProps = widgetProperties['dashboard'] || {};
  const addButtonRef = useRef(null);
  const rootRef = useRef(null);

  /* OverlayInteraction API — right-click / long-hold menu for the home surface.
     Avoids fighting form fields & buttons that have their own context. */
  useContextMenu(rootRef, (e) => {
    // elements can opt out of the home menu entirely (e.g. the Notepad has its own)
    if (e.target.closest?.('[data-oi-scope]')) return null;
    if (e.target.closest?.('input,textarea,select,[contenteditable],button,label')) {
      // only offer the menu on non-interactive chrome (empty background, headers)
      if (!e.target.closest?.('[data-oi-open-area]')) return null;
    }
    return {
      title: 'Home',
      items: [
        oiHeader('Listzy', '#38bdf8'),
        oiRow({ label: 'Add item', hint: 'focus form', onClick: () => {
          const input = rootRef.current?.querySelector('form input[type="text"]');
          input?.focus();
          input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } }),
        oiRow({ label: 'Refresh lists', onClick: () => dashboardRefreshRef.current?.() }),
        oiRow({ label: 'Open notepad', onClick: () => openNotepad() }),
        oiRow({ label: 'Manage widgets', hint: 'show/hide, zones', onClick: () => setWidgetDrawerOpen(true) }),
        oiSub('Tools', null, [
          oiRow({ label: 'Share list', onClick: () => setShowShare(true) }),
        ]),
        ...(user?.isAdmin ? [oiSep(), oiRow({
          label: isEditorActive ? 'Exit visual editor' : 'Visual editor (AVE)',
          checked: isEditorActive,
          onClick: toggleEditor,
        })] : []),
      ],
    };
  });
  
  // Debug: Log when editor mode changes
  useEffect(() => {
    console.log('🎨 AVE Editor Mode:', isEditorActive ? 'ACTIVE' : 'INACTIVE');
  }, [isEditorActive]);
  const isRecoveringFromError = useRef(false);
  const [versionInfo, setVersionInfo] = useState({ version: 'Loading...' });
  const { toasts, hideToast, success, error, warning, info } = useToast();
  const { notification, hideNotification, success: notifySuccess, error: notifyError, ask, confirm, confirmDelete } = useNotification();

  // Server updates are requested from inside the changelog viewer (admin
  // "Update Now" button) — the header badge opens the changelog.
  
  // Disable scroll sounds (too annoying)
  useScrollSound(false);
  const [activeList, setActiveList] = useState(null);
  const [lists, setLists] = useState([]);
  
  // TODO: Migrate to useSmartState for automatic cache sync and optimistic updates
  // const { items, loading: itemsLoading, addItem, updateItem, deleteItem, refresh } = useShoppingItems(activeList?.id);
  // For now, using manual state management (legacy)
  const [items, setItems] = useState([]);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [newItemName, setNewItemName] = useState('');
  const [itemAdvice, setItemAdvice] = useState(null); // { verdict, reasons[] }
  const [newItemQuantity, setNewItemQuantity] = useState('');
  const [newItemSize, setNewItemSize] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [manualPriceSet, setManualPriceSet] = useState(false); // Track if user manually set price
  const [showPriceNumpad, setShowPriceNumpad] = useState(false);
  const [newItemCategory, setNewItemCategory] = useState('');
  const [addCatAnchor, setAddCatAnchor] = useState(undefined); // anchor for animated category popup
  const [newItemIcon, setNewItemIcon] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [removedItems, setRemovedItems] = useState([]); // quick re-add feed for Smart Suggestions
  const [priceAdvisor, setPriceAdvisor] = useState({}); // per-store price intel keyed by lowercased item name

  // Debug: Log when icon changes
  useEffect(() => {
    console.log('newItemIcon changed to:', newItemIcon);
  }, [newItemIcon]);
  const [inventory, setInventory] = useState([]);
  const [categories, setCategories] = useState([]);
  const [smartSort, setSmartSort] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showNotepad, setShowNotepad] = useState(false);
  const [notepadDismissed, setNotepadDismissed] = useState(false);
  const openNotepad = () => { setNotepadDismissed(false); setShowNotepad(true); };
  const [loading, setLoading] = useState(true);
  const [itemPreferences, setItemPreferences] = useState([]);
  const [showLevelUp, setShowLevelUp] = useState(false);
  const [levelUpData, setLevelUpData] = useState(null);
  const [showCelebration, setShowCelebration] = useState(false);
  const [tripSummary, setTripSummary] = useState(null); // finished-list snapshot for the celebration steps
  const [showRecovery, setShowRecovery] = useState(false);
  const [completedLists, setCompletedLists] = useState([]);
  // List mode (flat) is the default; category mode groups like before.
  // Persisted so the choice survives reloads.
  const [hideCategories, setHideCategories] = useState(
    () => localStorage.getItem('itemListViewMode') !== 'category'
  );
  const setListViewMode = (flat) => {
    localStorage.setItem('itemListViewMode', flat ? 'list' : 'category');
    setHideCategories(flat);
  };
  const [showItemShortcuts, setShowItemShortcuts] = useState(false);
  const [showNewListModal, setShowNewListModal] = useState(false);
  const [showPriceLearning, setShowPriceLearning] = useState(false);
  const [editingListName, setEditingListName] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [newListStore, setNewListStore] = useState('');
  const [newStoreNick, setNewStoreNick] = useState('');
  const [storeNicks, setStoreNicks] = useState({}); // per-user store aliases (MDL 'store_nicks' pref)
  const [showAisleConfig, setShowAisleConfig] = useState(false);
  const [showStoreManager, setShowStoreManager] = useState(false);
  const [headerMenu, setHeaderMenu] = useState(null); // 'store' | 'more'

  // Close the shopping-list header menus on outside click
  useEffect(() => {
    if (!headerMenu) return undefined;
    const close = (e) => {
      if (!e.target.closest('[data-header-menu]')) setHeaderMenu(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [headerMenu]);

  // Keep the list dropdown's item count live for the active list —
  // previously it only refreshed on a full loadLists()/page change.
  useEffect(() => {
    if (!activeList?.id) return;
    // Guard: don't stamp another list's items onto the new selection
    // during the switch fetch.
    if (items.length > 0 && items[0]?.list_id && items[0].list_id !== activeList.id) return;
    setLists(prev => prev.map(l =>
      l.id === activeList.id ? { ...l, item_count: items.length } : l
    ));
  }, [items, activeList?.id]);
  const [addItemsMinimized, setAddItemsMinimized] = useState(false);
  const [customStores, setCustomStores] = useState([]);
  const [showCopyItemModal, setShowCopyItemModal] = useState(false);
  const [itemToCopy, setItemToCopy] = useState(null);
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false);
  const [checkOffCounter, setCheckOffCounter] = useState(0);
  const [itemSearchQuery, setItemSearchQuery] = useState('');
  const [hideNextItem, setHideNextItem] = useState(false);
  const [showListPanel, setShowListPanel] = useState(false);
  const [skippedItems, setSkippedItems] = useState([]);
  const [skippedItemsHistory, setSkippedItemsHistory] = useState([]);
  // Rotation offset for the "Looking for Next" cycle button — unlike skip
  // (which hides the item), cycling just moves the pointer so every
  // unchecked item stays in the loop and comes back around.
  const [cycleOffset, setCycleOffset] = useState(0);
  // Fresh list → restart the rotation from the top.
  useEffect(() => { setCycleOffset(0); setSkippedItems([]); setSkippedItemsHistory([]); }, [activeList?.id]);
  const [deletedItemsHistory, setDeletedItemsHistory] = useState([]);
  const [editingNextItem, setEditingNextItem] = useState(null);
  const [itemForNote, setItemForNote] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [showChangelog, setShowChangelog] = useState(false);
  // UpdateBanner's "Read update" button opens the changelog from anywhere —
  // the banner navigates here first when needed, then fires this event.
  useEffect(() => {
    const open = () => setShowChangelog(true);
    window.addEventListener('listzy:open-changelog', open);
    return () => window.removeEventListener('listzy:open-changelog', open);
  }, []);
  const [showCalculator, setShowCalculator] = useState(false);
  const [showNtfy, setShowNtfy] = useState(false);
  const [showAppsMenu, setShowAppsMenu] = useState(false);

  // Load item preferences for autocomplete
  const loadItemPreferences = async () => {
    try {
      const response = await itemsAPI.getPreferences();
      setItemPreferences(response.data || []);
    } catch (error) {
      console.error('Error loading item preferences:', error);
    }
  };

  // Store nicknames — per-user aliases stored as a JSON blob under one MDL pref key
  const loadStoreNicks = async () => {
    try {
      const raw = await getPreference('store_nicks');
      if (raw) setStoreNicks(JSON.parse(raw) || {});
    } catch { /* nickname map is cosmetic */ }
  };

  const saveStoreNickname = (store, nick) => {
    if (!store) return;
    const next = { ...storeNicks };
    const k = store.toLowerCase();
    if (nick?.trim()) next[k] = nick.trim(); else delete next[k];
    setStoreNicks(next);
    savePreference('store_nicks', JSON.stringify(next)).catch(() => {});
  };

  // Load custom stores from database
  const loadCustomStores = async () => {
    try {
      const response = await fetch('/api/stores/user', {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });
      if (response.ok) {
        const stores = await response.json();
        setCustomStores(stores);
      }
    } catch (error) {
      console.error('Error loading custom stores:', error);
    }
  };

  useEffect(() => {
    // Clear any potentially bad list ID from localStorage on mount
    const lastListId = localStorage.getItem('lastActiveListId');
    if (lastListId) {
      console.log('Found cached list ID:', lastListId);
      // We'll validate it when loadLists runs
    }
    
    // CRITICAL: Load lists and items first (blocking)
    const initializeApp = async () => {
      try {
        setLoading(true);
        
        // CRITICAL: Load lists and items first (parallel)
        await Promise.all([
          loadLists(true), // Force set active list on initial load
          loadCategories(), // Needed for item display
        ]);
        
        // Critical data loaded - UI can render now
        setLoading(false);
        
        // IMPORTANT: Load preferences and inventory (parallel, after lists)
        Promise.all([
          loadItemPreferences(),
          loadInventory(),
          loadCustomStores(),
          loadStoreNicks(),
        ]).catch(err => console.error('Error loading secondary data:', err));
        
        // NON-CRITICAL: Load suggestions last
        setTimeout(() => loadSuggestions(), 500);
      } catch (error) {
        console.error('Error initializing app:', error);
        setLoading(false);
        error('Failed to load shopping lists');
      }
    };
    
    initializeApp();

    // Fetch version info (non-critical, delayed)
    const fetchVersion = async () => {
      try {
        const response = await fetch('/api/system/status', {
          headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        });
        if (response.ok) {
          const data = await response.json();
          setVersionInfo({
            version: data.current_version?.substring(0, 7) || 'unknown'
          });
        }
      } catch (err) {
        console.error('Error fetching version:', err);
      }
    };
    setTimeout(fetchVersion, 500); // Delay version check
    // Check every 2 minutes
    const versionInterval = setInterval(fetchVersion, 2 * 60 * 1000);

    // Listen for sidebar tool clicks
    const handleSidebarTool = (event) => {
      const { action } = event.detail;
      if (action === 'share') setShowShare(true);
      if (action === 'notepad') openNotepad();
    };

    // Reload inventory when page becomes visible (e.g., returning from Pantry page)
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        loadInventory();
      }
    };

    window.addEventListener('sidebar-tool-click', handleSidebarTool);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    return () => {
      window.removeEventListener('sidebar-tool-click', handleSidebarTool);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(versionInterval);
    };
  }, []);

  useEffect(() => {
    if (activeList && activeList.id) {
      console.log('Active list changed to:', activeList.name, 'ID:', activeList.id);
      
      // Clear any flying animations when switching lists
      clearAnimations();
      
      // If we just recovered from an error, don't try to load again (items already set)
      if (isRecoveringFromError.current) {
        console.log('Skipping load - recovering from error');
        isRecoveringFromError.current = false;
        // Save to both MDL and localStorage (MDL is user-specific and persists)
        savePreference('last_active_list_id', activeList.id.toString());
        localStorage.setItem('lastActiveListId', activeList.id.toString());
        return;
      }
      
      // CRITICAL: Clear items immediately to prevent stale data
      setItems([]);
      setLoading(true);
      
      // Load new items
      loadListItems(activeList.id).finally(() => {
        setLoading(false);
      });
      
      // Remember last used list in MDL (user-specific, persists across devices and cache clears)
      savePreference('last_active_list_id', activeList.id.toString());
      localStorage.setItem('lastActiveListId', activeList.id.toString());
    } else if (activeList) {
      console.error('Active list has no ID:', activeList);
    }
  }, [activeList]);

  // '/' opens Item Shortcuts from anywhere — ignored while typing in fields
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target;
      if (el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.isContentEditable) return;
      e.preventDefault();
      setShowItemShortcuts(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (searchQuery.length >= 2) {
      searchItems();
    } else {
      setSearchResults([]);
    }
  }, [searchQuery]);

  // Auto-detect category, icon, and estimate price when item name changes
  // Only auto-detect if user hasn't already set values (from history or manually)
  useEffect(() => {
    // Only auto-detect if field is empty (not set from search results)
    if (newItemName && !newItemCategory) {
      const detectedCategory = detectCategory(newItemName);
      if (detectedCategory) {
        setNewItemCategory(detectedCategory);
      }
    }
    
    // Only auto-detect icon if not already set from user history
    if (newItemName && !newItemIcon) {
      const detectedIcon = detectIcon(newItemName);
      if (detectedIcon) {
        setNewItemIcon(detectedIcon);
      }
    }
    
    // Only estimate price if not already set from user history AND user hasn't manually set it
    if (newItemName && !newItemPrice && newItemCategory && !manualPriceSet) {
      const estimatedPrice = estimatePrice(newItemName, newItemCategory);
      setNewItemPrice(estimatedPrice.toFixed(2));
    }
  }, [newItemName, newItemCategory, newItemIcon, newItemPrice, manualPriceSet]);

  const loadLists = async (forceSetActive = false) => {
    try {
      const response = await shoppingAPI.getLists();
      console.log('Loaded lists:', response.data.map(l => ({ id: l.id, name: l.name, status: l.status })));
      setLists(response.data);
      
      // Only set activeList if we don't have one yet OR if forced (initial load)
      if (!activeList || forceSetActive) {
        // FAST PATH: Use localStorage immediately (instant)
        let lastListId = localStorage.getItem('lastActiveListId');
        
        // BACKGROUND: Sync with MDL (non-blocking)
        getPreference('last_active_list_id').then(mdlListId => {
          if (mdlListId && mdlListId !== lastListId) {
            // MDL has different value, use it and update localStorage
            localStorage.setItem('lastActiveListId', mdlListId);
            // If we already loaded a different list, switch to MDL preference
            const mdlList = response.data.find(l => l.id.toString() === mdlListId && l.status === 'active');
            if (mdlList && (!activeList || activeList.id.toString() !== mdlListId)) {
              setActiveList(mdlList);
            }
          } else if (!mdlListId && lastListId) {
            // Migrate localStorage to MDL in background
            savePreference('last_active_list_id', lastListId).catch(err => 
              console.warn('Failed to sync preference to MDL:', err)
            );
          }
        }).catch(err => console.warn('MDL preference fetch failed, using localStorage:', err));
        
        let listToActivate = null;
        
        if (lastListId) {
          listToActivate = response.data.find(l => l.id.toString() === lastListId && l.status === 'active');
          if (!listToActivate) {
            console.warn(`Cached list ID ${lastListId} not found in available lists`);
          }
        }
        
        // Fallback to first active list if last list not found
        if (!listToActivate) {
          const activeLists = response.data.filter(l => l.status === 'active');
          if (activeLists.length > 0) {
            listToActivate = activeLists[0];
            console.log('Using first active list:', listToActivate.name);
          }
        }
        
        if (listToActivate) {
          setActiveList(listToActivate);
        } else if (response.data.length === 0) {
          console.log('No lists found, creating default list for new user');
          // Auto-create a default list for new users (don't open modal)
          const defaultListData = {
            name: 'My Shopping List',
            store_name: null
          };
          await createNewList(defaultListData);
        }
      }
      
      setLoading(false);
    } catch (error) {
      console.error('Error loading lists:', error);
      setLoading(false);
    }
  };

  const loadListItems = async (listId, skipErrorHandling = false) => {
    try {
      console.log(`Loading items for list ID: ${listId}`);
      const response = await shoppingAPI.getList(listId);
      console.log('List response:', response.data);
      const itemsArray = response.data.items || [];
      console.log(`Setting ${itemsArray.length} items`);
      setItems(itemsArray);
    } catch (error) {
      // Only log error once, don't spam console
      if (!skipErrorHandling) {
        console.error('Error loading items:', error);
        
        // If list doesn't exist (404), switch to first available list (only once)
        if (error.response?.status === 404) {
          try {
            // Clear the bad list ID from localStorage
            localStorage.removeItem('lastActiveListId');
            
            const listsResponse = await shoppingAPI.getLists();
            if (listsResponse.data && listsResponse.data.length > 0) {
              const firstList = listsResponse.data[0];
              
              // Load the actual items for this list
              try {
                const listDetailsResponse = await shoppingAPI.getList(firstList.id);
                isRecoveringFromError.current = true; // Prevent useEffect from loading again
                setActiveList(firstList);
                setItems(listDetailsResponse.data.items || []);
                warning(`List not found. Switched to: ${firstList.name}`);
              } catch (loadErr) {
                // If we can't load this list either, just set empty items
                isRecoveringFromError.current = true;
                setActiveList(firstList);
                setItems([]);
                warning(`Switched to: ${firstList.name}`);
              }
            } else {
              // No lists exist, create a new one
              const newList = await shoppingAPI.createList({ name: 'My Shopping List' });
              setLists([newList.data]);
              isRecoveringFromError.current = true; // Prevent useEffect from loading again
              setActiveList(newList.data);
              setItems([]);
              info('Created new shopping list');
            }
          } catch (err) {
            // Silent fail to prevent spam
            console.error('Error during 404 recovery:', err);
            setItems([]);
          }
        }
      } else {
        // Silent fail
        setItems([]);
      }
    }
  };

  const loadSuggestions = async () => {
    try {
      const response = await suggestionsAPI.getSmartSuggestions();
      setSuggestions(response.data);
      // Price advisor is best-effort — keyed by lowercased item name.
      const names = (response.data || []).map(s => s.item).filter(Boolean);
      const adv = await suggestionsAPI.getPriceAdvisor(activeList?.store_name, names);
      setPriceAdvisor(adv.data);
    } catch (error) {
      console.error('Error loading suggestions:', error);
    }
    // Independent — a missing table/endpoint must not block suggestions
    try {
      const removed = await suggestionsAPI.getRecentlyRemoved();
      setRemovedItems(removed.data);
    } catch (error) {
      console.warn('Error loading recently-removed:', error);
    }
  };

  const loadInventory = async () => {
    try {
      // Home Inventory (/api/inventory) — map to the widget's field names:
      // current_quantity -> quantity, manual/estimated expiry -> expiry_date
      const items = await inventoryAPI.getItems();
      setInventory((items || []).map((it) => ({
        ...it,
        quantity: it.current_quantity ?? it.quantity,
        expiry_date: it.manual_expiry_date || it.estimated_expiry_date || it.expiry_date || null,
      })));
    } catch (error) {
      console.error('Error loading inventory:', error);
    }
  };

  const loadCategories = async () => {
    try {
      const response = await categoriesAPI.getCategories();
      setCategories(response.data || []);
    } catch (error) {
      console.error('Error loading categories:', error);
      // Set default categories if API fails
      setCategories([
        { id: 1, name: 'Produce', icon: '🥬' },
        { id: 2, name: 'Meat', icon: '🥩' },
        { id: 3, name: 'Dairy', icon: '🥛' },
        { id: 4, name: 'Bakery', icon: '🍞' },
        { id: 5, name: 'Frozen', icon: '🧊' },
        { id: 6, name: 'Pantry', icon: '🥫' },
        { id: 7, name: 'Snacks', icon: '🍿' },
        { id: 8, name: 'Beverages', icon: '🥤' },
        { id: 9, name: 'Other', icon: '📦' },
      ]);
    }
  };

  const searchItems = async () => {
    try {
      const response = await suggestionsAPI.searchItems(searchQuery);
      setSearchResults(response.data);
      if (searchQuery.trim().length >= 2) track('search.query', { q: searchQuery.trim().slice(0, 80) });
    } catch (error) {
      console.error('Error searching items:', error);
    }
  };

  // Re-clicking the active "Dashboard" sidebar item refreshes + scrolls to top
  const dashboardRefreshRef = useRef(null);
  dashboardRefreshRef.current = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    loadLists();
    loadInventory();
    loadSuggestions();
  };
  useEffect(() => {
    const handleReselect = (e) => {
      if (e.detail?.path === '/') dashboardRefreshRef.current?.();
    };
    window.addEventListener('sidebar-reselect', handleReselect);
    return () => window.removeEventListener('sidebar-reselect', handleReselect);
  }, []);

  const deleteItemHistory = async (itemId) => {
    try {
      await suggestionsAPI.deleteItem(itemId);
      // Refresh search results
      if (searchQuery.length >= 2) {
        await searchItems();
      }
    } catch (error) {
      console.error('Error deleting item history:', error);
      error('Failed to delete item from history');
    }
  };

  const createNewList = async (listData = null) => {
    // If no data provided, open the modal
    if (!listData) {
      setShowNewListModal(true);
      return;
    }

    try {
      const response = await shoppingAPI.createList(listData);
      await loadLists();
      setActiveList(response.data);
      // Don't call loadListItems here - the useEffect will handle it
    } catch (error) {
      console.error('Error creating list:', error);
    }
  };

  const deleteList = async (listId) => {
    if (lists.length <= 1) {
      warning('You must have at least one shopping list');
      return;
    }
    
    const listToDeleteObj = lists.find(l => l.id === listId);
    confirmDelete(
      `Delete "${listToDeleteObj?.name || 'this list'}"?`,
      'All items will be removed permanently.',
      async () => {
        try {
          const wasActiveList = activeList?.id === listId;
          
          await shoppingAPI.deleteList(listId);
          success('Shopping list deleted');
          const response = await shoppingAPI.getLists();
          setLists(response.data);
          
          // If we deleted the active list, switch to the first available list
          if (wasActiveList && response.data.length > 0) {
            const newActiveList = response.data[0];
            setActiveList(newActiveList);
          } else if (response.data.length === 0) {
            // If no lists left, create a new one
            await createNewList();
          }
        } catch (err) {
          console.error('Error deleting list:', err);
          error('Failed to delete shopping list');
        }
      }
    );
  };

  const loadCompletedLists = async () => {
    try {
      const response = await shoppingAPI.getCompletedLists();
      setCompletedLists(response.data);
      setShowRecovery(true);
    } catch (error) {
      console.error('Error loading completed lists:', error);
      error('Failed to load completed lists');
    }
  };

  const restoreList = async (listId) => {
    try {
      const response = await shoppingAPI.restoreList(listId);
      await loadLists();
      setActiveList(response.data);
      // Don't call loadListItems here - the useEffect will handle it
      setShowRecovery(false);
      success('Shopping list restored successfully!');
    } catch (error) {
      console.error('Error restoring list:', error);
      error('Failed to restore shopping list');
    }
  };

  const handlePriceLearningSubmit = async ({ itemName, price, store, aisleNumber, notes }) => {
    try {
      // MDL integration — the track-item pipeline (item names, price stats,
      // patterns) also feeds the beta-tester contribution counts shown to admins
      learnPrice(itemName, price);
      await trackItem({
        itemName,
        price,
        quantity: 1,
        unit: notes || '',
        store: store || activeList?.store_name || null,
        listId: activeList?.id || null,
        userTyped: true,
      });
      if (aisleNumber) {
        // Aisle learning — feeds the Most-Likely-Aisle predictions
        reportAisle({
          itemName,
          aisleNumber,
          storeId: store || activeList?.store_name || null,
          wasCorrect: null,
        });
      }
    } catch (err) {
      console.error('Error saving price data:', err);
      error('Failed to save price data');
    }
  };

  const updateListName = async () => {
    if (!newListName.trim() || !activeList) return;
    
    try {
      const updateData = { 
        name: newListName.trim(),
        store_name: newListStore || null
      };
      await shoppingAPI.updateList(activeList.id, updateData);
      setActiveList({ ...activeList, ...updateData });
      await loadLists();

      // Save the store nickname (per-user alias — stored on the store, not the list)
      if (newListStore) saveStoreNickname(newListStore, newStoreNick);
      
      // Auto-enable smart sort when store is set for efficient shopping
      if (newListStore && !smartSort) {
        setSmartSort(true);
        info('🏪 List sorted by store aisles for fastest shopping!');
      }
      
      success('List updated!');
      setEditingListName(false);
      setNewListName('');
      setNewListStore('');
      setNewStoreNick('');
    } catch (err) {
      console.error('Error updating list:', err);
      console.error('Error response:', err.response?.data);
      const errorMsg = err.response?.data?.error || err.response?.data?.details || err.message || 'Unknown error';
      
      // Make store location errors more noticeable
      if (newListStore && newListStore !== activeList.store_name) {
        error(`⚠️ STORE LOCATION UPDATE FAILED: ${errorMsg}`, { duration: 8000 });
        // Keep the modal open so user can retry
      } else {
        error(`Failed to update list: ${errorMsg}`);
        setEditingListName(false);
        setNewListName('');
        setNewListStore('');
        setNewStoreNick('');
      }
    }
  };

  // Get sorted items based on store selection
  const getSortedItems = () => {
    const validItems = (items || []).filter(item => item != null);
    if (!smartSort) return validItems;
    
    // Use new smart sorting with temperature zones and fragility rules
    // This ensures: produce first, frozen last, fragile items on top
    return smartSortItems(validItems, null); // TODO: Pass store template when available
  };

  // Get next unchecked item for "Looking for Next" feature
  const getNextItem = () => {
    const unchecked = getSortedItems().filter(item => item && !item.is_checked && !skippedItems.includes(item.id));
    if (unchecked.length === 0) return null;
    return unchecked[cycleOffset % unchecked.length];
  };

  // Cycle — rotate to the following unchecked item; wraps around so
  // nothing is hidden (skip still exists for true skips).
  const cycleNextItem = () => {
    const unchecked = getSortedItems().filter(item => item && !item.is_checked && !skippedItems.includes(item.id));
    if (unchecked.length > 1) setCycleOffset(prev => (prev + 1) % unchecked.length);
  };

  // Skip current item and move to next
  const skipNextItem = () => {
    const nextItem = getNextItem();
    if (nextItem) {
      setSkippedItemsHistory(prev => [...prev, nextItem.id]);
      setSkippedItems(prev => [...prev, nextItem.id]);
    }
  };

  // Back - go back to previous skipped item
  const goBack = () => {
    if (skippedItemsHistory.length > 0) {
      const lastSkipped = skippedItemsHistory[skippedItemsHistory.length - 1];
      setSkippedItems(prev => prev.filter(id => id !== lastSkipped));
      setSkippedItemsHistory(prev => prev.slice(0, -1));
    }
  };

  // Undo - restore last removed item
  const undoRemove = async () => {
    if (deletedItemsHistory.length > 0) {
      const lastDeleted = deletedItemsHistory[deletedItemsHistory.length - 1];
      
      console.log('Attempting to restore item:', lastDeleted);
      console.log('Active list ID:', activeList?.id);
      
      if (!activeList || !activeList.id) {
        error('No active list selected');
        return;
      }
      
      try {
        // Re-add the item to the list with all fields
        const itemToRestore = {
          item_name: lastDeleted.item_name,
          quantity: lastDeleted.quantity || 1,
          unit: lastDeleted.unit || '',
          category: lastDeleted.category || null,
          category_name: lastDeleted.category_name || null,
          item_icon: lastDeleted.item_icon || null,
          notes: lastDeleted.notes || null,
          price: lastDeleted.price || null,
          aisle: lastDeleted.aisle || null,
          is_checked: false
        };
        
        console.log('Item to restore:', itemToRestore);
        
        const result = await shoppingAPI.addItem(activeList.id, itemToRestore);
        console.log('Restore result:', result);
        
        await loadListItems(activeList.id);
        setDeletedItemsHistory(prev => prev.slice(0, -1));
        success(`${lastDeleted.item_name} restored!`);
      } catch (err) {
        console.error('Error restoring item:', err);
        console.error('Error details:', err.response?.data || err.message);
        console.error('Item data:', lastDeleted);
        error(`Failed to restore item: ${err.response?.data?.error || err.message}`);
      }
    }
  };

  // Look for specific item - skip all items until we reach this one
  const handleLookForThis = (targetItem) => {
    const sortedItems = getSortedItems();
    const itemsToSkip = [];
    
    // Skip all unchecked items before the target item
    for (const item of sortedItems) {
      if (item.id === targetItem.id) break;
      if (!item.is_checked && !skippedItems.includes(item.id)) {
        itemsToSkip.push(item.id);
      }
    }
    
    // Add to skipped items
    if (itemsToSkip.length > 0) {
      setSkippedItems(prev => [...prev, ...itemsToSkip]);
      setSkippedItemsHistory(prev => [...prev, ...itemsToSkip]);
    }
    
    // Scroll to Looking for Next section
    const lookingForNextElement = document.querySelector('[data-looking-for-next]');
    if (lookingForNextElement) {
      lookingForNextElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // Flash animation
      lookingForNextElement.classList.add('ring-4', 'ring-purple-500', 'ring-opacity-50');
      setTimeout(() => {
        lookingForNextElement.classList.remove('ring-4', 'ring-purple-500', 'ring-opacity-50');
      }, 2000);
    }
  };

  // Quick price update from Looking for Next
  const handlePriceUpdate = async (itemId, price, isAutoSave = false) => {
    try {
      const item = items.find(i => i.id === itemId);
      if (!item) return;

      // Update item price
      await shoppingAPI.updateItem(activeList.id, itemId, {
        price: price
      });
      
      // Save to price history for learning
      try {
        await shoppingAPI.savePriceHistory({
          item_name: item.item_name,
          price: price,
          quantity: item.quantity || 1,
          store_name: activeList.store_name || 'Unknown',
          user_id: user.id,
          notes: isAutoSave ? 'Auto-saved after 3s' : 'Manual save'
        });
        console.log(`Price saved to history: $${price} for ${item.item_name}`);
      } catch (historyErr) {
        console.error('Failed to save price history:', historyErr);
        // Don't fail the whole operation if history save fails
      }
      
      // Update local state
      setItems(prevItems => prevItems.map(i => 
        i.id === itemId ? { ...i, price } : i
      ));
      
      if (!isAutoSave) {
        success(`Price updated: $${price.toFixed(2)}`);
      }
    } catch (err) {
      console.error('Error updating price:', err);
      error('Failed to update price');
    }
  };

  // Aisle change from the QuickAislePicker — applies to every duplicate
  // row in a grouped item, then reloads so badges refresh properly
  const handleAisleChange = async (item, aisleNumber, aisleName) => {
    const ids = item.ids || [item.id];
    try {
      await Promise.all(ids.map(id =>
        shoppingAPI.updateItem(activeList.id, id, { aisle_number: aisleNumber, aisle_name: aisleName })
      ));
      await loadListItems(activeList.id);
      success(aisleNumber != null ? `Aisle set to ${aisleNumber}` : 'Aisle cleared');
    } catch (err) {
      console.error('Error updating aisle:', err);
      error('Failed to update aisle');
    }
  };

  // Unit change from the QuickUnitPicker — same group semantics as
  // aisle changes: apply to every duplicate row, then reload.
  const handleUnitChange = async (item, unit) => {
    const ids = item.ids || [item.id];
    try {
      await Promise.all(ids.map(id =>
        shoppingAPI.updateItem(activeList.id, id, { unit })
      ));
      await loadListItems(activeList.id);
      success(unit ? `Unit set to ${unit}` : 'Unit cleared');
    } catch (err) {
      console.error('Error updating unit:', err);
      error('Failed to update unit');
    }
  };

  // Splurge flag — marks a row as an intentional treat. Optimistic toggle
  // so the rose accent flips instantly; same group semantics (apply to all
  // duplicate rows) as aisle/unit changes.
  const handleToggleSplurge = async (item) => {
    const ids = item.ids || [item.id];
    const next = !item.is_splurge;
    setItems(prev => prev.map(i =>
      ids.includes(i.id) ? { ...i, is_splurge: next } : i
    ));
    try {
      await Promise.all(ids.map(id =>
        shoppingAPI.updateItem(activeList.id, id, { is_splurge: next })
      ));
      success(next ? `Marked "${item.item_name}" as a splurge` : `Removed splurge from "${item.item_name}"`);
    } catch (err) {
      console.error('Error toggling splurge:', err);
      setItems(prev => prev.map(i =>
        ids.includes(i.id) ? { ...i, is_splurge: !next } : i
      ));
      error('Failed to update splurge flag');
    }
  };

  // Quick quantity change - Optimistic update for instant feedback
  const handleQuantityChange = async (item, delta) => {
    let updatedQuantity;
    
    // Optimistic update - update UI immediately with functional update
    // IMPORTANT: Calculate new quantity from CURRENT state, not stale item object
    setItems(prevItems => {
      const currentItem = prevItems.find(i => i.id === item.id);
      if (!currentItem) {
        return prevItems;
      }
      
      // CRITICAL: Parse quantity as number! DB returns it as string "1.00"
      // Without parseFloat, "1.00" + 1 = "1.001" (string concatenation)
      const currentQty = parseFloat(currentItem.quantity) || 1;
      updatedQuantity = Math.max(1, currentQty + delta);
      
      const newItems = prevItems.map(i => {
        if (i.id === item.id) {
          return { ...i, quantity: updatedQuantity };
        }
        return i;
      });
      return newItems;
    });
    
    // Update server in background - DON'T await to prevent blocking
    shoppingAPI.updateItem(activeList.id, item.id, {
      quantity: updatedQuantity
    }).then(() => {
      // Success - no action needed
    }).catch(err => {
      console.error('Error updating quantity:', err);
      error('Failed to update quantity');
      // Revert on error
      loadListItems(activeList.id);
    });
  };

  // Defer item - don't need right now
  const handleDeferItem = async (item) => {
    try {
      // Save item to history before deleting so we can undo
      setDeletedItemsHistory(prev => [...prev, {
        item_name: item.item_name,
        quantity: item.quantity,
        unit: item.unit,
        category: item.category,
        category_name: item.category_name,
        item_icon: item.item_icon,
        notes: item.notes,
        price: item.price,
        aisle: item.aisle
      }]);
      
      await deleteItem(item.id);
      success(`${item.item_name} removed - click Undo to restore!`);
    } catch (err) {
      error('Failed to remove item');
    }
  };

  // Get peek at next item (after current)
  const getPeekNextItem = () => {
    const unchecked = getSortedItems().filter(item => item && !item.is_checked && !skippedItems.includes(item.id));
    if (unchecked.length < 2) return null;
    return unchecked[(cycleOffset + 1) % unchecked.length];
  };

  // Add note to item
  const handleAddNote = (item) => {
    setItemForNote(item);
    setNoteText(item.notes || '');
  };

  const saveNote = async () => {
    if (!itemForNote) return;
    try {
      await shoppingAPI.updateItem(activeList.id, itemForNote.id, {
        ...itemForNote,
        notes: noteText
      });
      await loadListItems(activeList.id);
      setItemForNote(null);
      setNoteText('');
      success('Note saved!');
    } catch (err) {
      console.error('Error saving note:', err);
      error('Failed to save note');
    }
  };

  const removeNote = async (item) => {
    try {
      await shoppingAPI.updateItem(activeList.id, item.id, {
        ...item,
        notes: ''
      });
      await loadListItems(activeList.id);
      success('Note removed!');
    } catch (err) {
      console.error('Error removing note:', err);
      error('Failed to remove note');
    }
  };

  // Mark item as unavailable
  const handleMarkUnavailable = async (item) => {
    try {
      await shoppingAPI.updateItem(activeList.id, item.id, {
        ...item,
        notes: (item.notes || '') + ' [OUT OF STOCK]'
      });
      await loadListItems(activeList.id);
      // Skip this item
      setSkippedItems(prev => [...prev, item.id]);
      success(`${item.item_name} marked as unavailable`);
    } catch (err) {
      console.error('Error marking unavailable:', err);
      error('Failed to mark item');
    }
  };

  // Change store - move item to different list
  const handleChangeStore = (item) => {
    setItemToCopy(item);
    setShowCopyItemModal(true);
  };
  
  // Scroll to item in the list
  const scrollToItem = (itemId) => {
    const element = document.getElementById(`item-${itemId}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // Flash highlight
      element.classList.add('ring-4', 'ring-purple-500', 'ring-opacity-50');
      setTimeout(() => {
        element.classList.remove('ring-4', 'ring-purple-500', 'ring-opacity-50');
      }, 2000);
    }
  };
  
  // Filter items by search query
  const getFilteredItems = () => {
    const sorted = getSortedItems();
    if (!itemSearchQuery.trim()) return sorted;
    
    const query = itemSearchQuery.toLowerCase();
    return sorted.filter(item => 
      item.item_name.toLowerCase().includes(query) ||
      (item.category && item.category.toLowerCase().includes(query)) ||
      (item.aisle_name && item.aisle_name.toLowerCase().includes(query))
    );
  };

  // Get items in the same aisle/category as the next item
  const getSameAisleItems = (nextItem) => {
    if (!nextItem) return [];
    
    const sortedItems = getSortedItems();
    
    // First try to group by aisle
    if (nextItem.aisle) {
      return sortedItems
        .filter(item => 
          item.id !== nextItem.id && 
          item.aisle === nextItem.aisle &&
          !skippedItems.includes(item.id)
        )
        .slice(0, 10); // Show max 10 same-aisle items
    }
    
    // If no aisle, group by category
    const category = nextItem.category_name || nextItem.category;
    if (category) {
      return sortedItems
        .filter(item => 
          item.id !== nextItem.id && 
          (item.category_name === category || item.category === category) &&
          !skippedItems.includes(item.id)
        )
        .slice(0, 10); // Show max 10 same-category items
    }
    
    return [];
  };

  const addItem = async (e) => {
    e.preventDefault();
    
    if (!newItemName.trim()) return;
    
    if (!activeList) {
      alert('No shopping list selected. Creating a new list...');
      await createNewList();
      return;
    }

    try {
      const itemName = newItemName.trim();
      const itemPrice = parseFloat(newItemPrice) || 0;
      const itemIcon = newItemIcon;
      
      const response = await shoppingAPI.addItem(activeList.id, {
        itemName: itemName,
        quantity: newItemQuantity ? parseFloat(newItemQuantity) : 1,
        unit: newItemSize || '',
        price: itemPrice,
        category: newItemCategory,
        icon: itemIcon,
      });

      // Learn user preferences if they set custom values
      if (itemIcon) {
        learnIcon(itemName, itemIcon);
      }
      if (newItemPrice && itemPrice > 0) {
        learnPrice(itemName, itemPrice);
      }

      // MDL tracking — fire-and-forget, never blocks the UI
      trackItem({
        itemName,
        price: itemPrice || null,
        quantity: newItemQuantity ? parseFloat(newItemQuantity) : 1,
        unit: newItemSize || null,
        store: activeList.store_name || null,
        listId: activeList.id,
        icon: itemIcon || null,
        userTyped: true
      });

      // Trigger flying animation
      if (addButtonRef.current) {
        triggerFlyingAnimation({
          item_name: itemName,
          item_icon: itemIcon || detectIcon(itemName),
        }, addButtonRef.current);
      }

      setNewItemName('');
      setItemAdvice(null);
      setNewItemQuantity('');
      setNewItemSize('');
      setNewItemPrice('');
      setManualPriceSet(false); // Reset manual price flag
      setNewItemCategory('');
      setNewItemIcon('');
      setSearchQuery('');
      setSearchResults([]);
      
      // Add item to state immediately (optimistic update)
      setItems(prevItems => [...prevItems, response.data]);
      
      // Debounced reload - only reload after 1 second of no activity
      // This prevents multiple API calls when adding items rapidly
      if (window.itemAddDebounceTimer) {
        clearTimeout(window.itemAddDebounceTimer);
      }
      window.itemAddDebounceTimer = setTimeout(async () => {
        await loadListItems(activeList.id);
        await loadSuggestions();
      }, 1000);
      
      // Award XP
      if (window.addXP) {
        window.addXP(XP_REWARDS.ADD_ITEM, 'Added item to list');
        showXPNotification(XP_REWARDS.ADD_ITEM, 'Item added!');
      }
      
      // Show success notification
      notifySuccess(`${itemName} added to your list!`, 'Item Added');
    } catch (error) {
      console.error('Error adding item:', error);
      notifyError('Failed to add item. Please try again.', 'Error');
    }
  };

  // Quick-add from the Deals widget's weekly-ad rows — name+price from the
  // ad, same optimistic-add + debounced-reload pattern as handleAddItem.
  const handleQuickAddAdItem = async ({ name, price, category }) => {
    if (!activeList?.id || !name) return;
    try {
      const response = await shoppingAPI.addItem(activeList.id, {
        itemName: name,
        quantity: 1,
        unit: '',
        price: price != null ? parseFloat(price) : 0,
        category: category || '',
      });
      setItems((prev) => [...prev, response.data]);
      trackItem({
        itemName: name,
        price: price ?? null,
        quantity: 1,
        store: activeList.store_name || null,
        listId: activeList.id,
        source: 'weekly-ad',
      });
      if (window.itemAddDebounceTimer) clearTimeout(window.itemAddDebounceTimer);
      window.itemAddDebounceTimer = setTimeout(async () => {
        await loadListItems(activeList.id);
        await loadSuggestions();
      }, 1000);
      notifySuccess(`${name} added from the weekly ad`, 'Ad Item Added');
    } catch (error) {
      console.error('Error adding ad item:', error);
      notifyError('Failed to add ad item.', 'Error');
    }
  };

  const addTemplateItems = async (templateItems) => {
    if (!activeList) {
      info('Creating a new shopping list...');
      await createNewList();
      return;
    }

    try {
      // Add all template items
      for (const item of templateItems) {
        await shoppingAPI.addItem(activeList.id, {
          itemName: item.name,
          quantity: item.quantity || 1,
          unit: item.unit || '',
          price: 0,
          category: item.category || '',
          icon: item.icon || '',
        });
      }

      await loadListItems(activeList.id);
      
      // Award XP for bulk add
      if (window.addXP) {
        const xpAmount = XP_REWARDS.ADD_ITEM * templateItems.length;
        window.addXP(xpAmount, `Added ${templateItems.length} items from template`);
        showXPNotification(xpAmount, `${templateItems.length} items added!`);
      }
    } catch (error) {
      console.error('Error adding template items:', error);
      error('Failed to add some items');
    }
  };

  const addSuggestion = async (suggestion) => {
    if (!activeList) return;

    try {
      await shoppingAPI.addItem(activeList.id, {
        itemName: suggestion.item,
        quantity: suggestion.quantity || 1,
        unit: suggestion.unit || '',
        price: suggestion.price || 0,
        category: suggestion.category || '',
        icon: suggestion.icon || '',
      });

      // MDL tracking — marks this came from a suggestion (non-blocking)
      trackItem({
        itemName: suggestion.item,
        quantity: suggestion.quantity || 1,
        unit: suggestion.unit || null,
        store: activeList.store_name || null,
        listId: activeList.id,
        wasSuggestion: true,
        userTyped: false
      });

      await loadListItems(activeList.id);
      await loadSuggestions();
    } catch (error) {
      console.error('Error adding suggestion:', error);
    }
  };

  const handleCheckItem = async (item) => {
    const newCheckedState = !item.is_checked;
    
    // If checking off and has a price, save to price history
    if (newCheckedState && item.price && parseFloat(item.price) > 0) {
      try {
        await shoppingAPI.savePriceHistory({
          item_name: item.item_name,
          price: parseFloat(item.price),
          quantity: item.quantity || 1,
          store_name: activeList.store_name || 'Unknown',
          user_id: user.id,
          notes: 'Checked off item'
        });
        console.log(`Price saved on check-off: $${item.price} for ${item.item_name}`);
      } catch (historyErr) {
        console.error('Failed to save price history on check:', historyErr);
      }
    }
    
    // Play sound effect
    playSound(newCheckedState ? 'check' : 'uncheck');
    
    // Optimistic update - update UI immediately
    setItems(prevItems => 
      prevItems.map(i => 
        i.id === item.id ? { ...i, is_checked: newCheckedState } : i
      )
    );
    
    try {
      // Update backend
      await shoppingAPI.updateItem(activeList.id, item.id, {
        isChecked: newCheckedState,
      });
      
      // Record check-off order for learning (only when checking, not unchecking)
      if (newCheckedState && activeList) {
        const nextOrder = checkOffCounter + 1;
        setCheckOffCounter(nextOrder);
        
        // Send to backend for learning (non-blocking)
        fetch(`/api/shopping/lists/${activeList.id}/items/${item.id}/check`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ checkOffOrder: nextOrder })
        }).catch(err => console.error('Error recording check-off:', err));
      }
    } catch (updateErr) {
      // If 404, item already deleted - just reload
      if (updateErr.message?.includes('404') || updateErr.response?.status === 404) {
        await loadListItems(activeList.id);
      } else {
        // Real error - revert and show error
        console.error('Error updating item:', updateErr);
        setItems(prevItems =>
          prevItems.map(i =>
            i.id === item.id ? { ...i, is_checked: !newCheckedState } : i
          )
        );
        error('Failed to update item');
      }
    }
  };

  const deleteItem = async (itemId) => {
    try {
      // Optimistically remove from UI immediately
      setItems(prevItems => prevItems.filter(item => item.id !== itemId));
      
      // Then delete from backend
      await shoppingAPI.deleteItem(activeList.id, itemId);
      
      // Reload to ensure sync
      await loadListItems(activeList.id);
    } catch (error) {
      // If 404, item already deleted - this is fine, just reload
      if (error.message?.includes('404') || error.response?.status === 404) {
        await loadListItems(activeList.id);
      } else {
        // Real error - show to user and reload
        console.error('Error deleting item:', error);
        error('Failed to delete item');
        await loadListItems(activeList.id);
      }
    }
  };

  const handleCopyMove = (item) => {
    setItemToCopy(item);
    setShowCopyItemModal(true);
  };

  const copyItemToList = async (item, targetListId) => {
    try {
      // Add item to target list
      for (const id of item.ids) {
        const itemData = items.find(i => i.id === id);
        await shoppingAPI.addItem(targetListId, {
          itemName: itemData.item_name,
          quantity: itemData.quantity,
          unit: itemData.unit,
          price: itemData.price,
          category: itemData.category,
          icon: itemData.item_icon,
          notes: itemData.notes,
          aisleNumber: itemData.aisle_number,
          aisleName: itemData.aisle_name,
          upc: itemData.upc,
          isOnSale: itemData.is_on_sale,
          originalPrice: itemData.original_price
        });
      }
      success(`Copied "${item.item_name}" to list`);
    } catch (error) {
      console.error('Error copying item:', error);
      error('Failed to copy item');
    }
  };

  const moveItemToList = async (item, targetListId) => {
    try {
      console.log('Moving item:', item);
      console.log('Target list ID:', targetListId);
      console.log('Item IDs:', item.ids);
      
      // Add to target list
      for (const id of item.ids) {
        const itemData = items.find(i => i.id === id);
        console.log('Found item data:', itemData);
        
        if (!itemData) {
          console.error('Item data not found for ID:', id);
          continue;
        }
        
        const addResponse = await shoppingAPI.addItem(targetListId, {
          itemName: itemData.item_name,
          quantity: itemData.quantity,
          unit: itemData.unit,
          price: itemData.price,
          category: itemData.category,
          icon: itemData.item_icon,
          notes: itemData.notes,
          aisleNumber: itemData.aisle_number,
          aisleName: itemData.aisle_name,
          upc: itemData.upc,
          isOnSale: itemData.is_on_sale,
          originalPrice: itemData.original_price
        });
        console.log('Added to target list:', addResponse);
      }
      
      // Delete from current list
      for (const id of item.ids) {
        console.log('Deleting item ID:', id, 'from list:', activeList.id);
        const deleteResponse = await shoppingAPI.deleteItem(activeList.id, id);
        console.log('Delete response:', deleteResponse);
      }
      
      // Refresh the current list to show updated items
      console.log('Refreshing list items...');
      const response = await shoppingAPI.getList(activeList.id);
      console.log('Got fresh list data:', response.data);
      setItems([...response.data.items]); // Force new array reference to trigger re-render
      console.log('List refreshed, new items count:', response.data.items.length);
      
      success(`Moved "${item.item_name}" to another list`);
    } catch (error) {
      console.error('Error moving item:', error);
      console.error('Error details:', error.response?.data);
      error(`Failed to move item: ${error.message}`);
    }
  };

  const saveListAsTemplate = () => {
    if (!activeList || items.length === 0) {
      error('Cannot save empty list as template');
      return;
    }
    setShowSaveTemplateModal(true);
  };

  const saveTemplateWithName = async (templateName) => {
    try {
      const response = await fetch('/api/shopping/templates', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          name: templateName,
          items: items.map(item => ({
            item_name: item.item_name,
            quantity: item.quantity,
            unit: item.unit,
            category: item.category,
            item_icon: item.item_icon
          }))
        })
      });

      const data = await response.json();

      if (response.ok) {
        success(`Saved "${templateName}" as template!`);
        setShowSaveTemplateModal(false);
      } else {
        throw new Error(data.error || 'Failed to save template');
      }
    } catch (err) {
      console.error('Error saving template:', err);
      error(err.message || 'Failed to save template. Please try again.');
    }
  };

  const completeList = async () => {
    if (!activeList) return;

    try {
      // Capture the finished list before createNewList swaps it out — the
      // celebration card + the trip handoff to /staging both read these.
      const finishedName = activeList.name;
      const finishedItems = items.length;
      const finishedChecked = checkedCount;
      const finishedCost = totalCost;
      // Unchecked items vanish when the list completes — snapshot them so
      // the Unpack screen can offer one-tap re-add onto the new list.
      const skipped = items
        .filter(i => i && !i.is_checked)
        .map(i => ({ item_name: i.item_name, quantity: i.quantity || 1, unit: i.unit || '', price: i.price || 0, category: i.category || '', icon: i.item_icon || i.icon || null }));
      setTripSummary({ listName: finishedName, itemCount: finishedItems, checkedCount: finishedChecked, totalCost: finishedCost });

      // Success - no sound needed

      // Show celebration animation
      setShowCelebration(true);

      // Complete the shopping trip
      await shoppingAPI.completeList(activeList.id);

      // Move checked items to staging area — put-away there writes them
      // into Home Inventory, so adding them here too would double every row.
      let stagedCount = 0;
      try {
        const moved = await stagingAPI.moveFromShoppingList(activeList.id);
        stagedCount = moved?.data?.count ?? moved?.count ?? 0;
      } catch (stagingError) {
        console.error('Error moving to staging:', stagingError);
        // Don't fail the whole operation, but tell the user the unpack
        // screen will be empty — silent staging failures were invisible.
        error('Items could not be moved to Unpack — your trip completed, but nothing is staged to put away.');
      }
      
      // Award XP for completing trip
      const tripData = {
        items: items,
        actualCost: totalCost,
        allItemsChecked: checkedCount === items.length,
        duration: null
      };
      
      // Call XP API to award points
      try {
        const xpResponse = await fetch('/api/xp/complete-trip', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ tripData })
        });
        
        const xpResult = await xpResponse.json();
        
        // Show level up modal if user leveled up (faster)
        if (xpResult.levelUp) {
          setTimeout(() => {
            setLevelUpData(xpResult);
            setShowLevelUp(true);
            // Level up - no sound
          }, 800); // Reduced from 1500ms to 800ms
        }
      } catch (xpError) {
        console.error('Error awarding XP:', xpError);
      }
      
      await createNewList();
      await loadInventory();
      await loadSuggestions();

      // Celebration card walks through what happens next, then lands on
      // Unpack carrying the trip summary for the guided put-away banner.
      setTimeout(() => {
        setShowCelebration(false);
        navigate('/staging', {
          state: {
            trip: {
              listName: finishedName,
              itemCount: finishedItems,
              checkedCount: finishedChecked,
              totalCost: finishedCost,
              stagedCount,
              skippedItems: skipped,
              completedAt: Date.now(),
            },
          },
        });
        setTripSummary(null);
      }, 2800);
    } catch (error) {
      console.error('Error completing list:', error);
      setShowCelebration(false);
    }
  };
  
  const totalCost = items.reduce((sum, item) => sum + ((item?.price || 0) * (item?.quantity || 0)), 0);
  const checkedTotal = items.reduce((sum, item) => sum + (item?.is_checked ? (item?.price || 0) * (item?.quantity || 0) : 0), 0);
  const checkedCount = items.filter(item => item?.is_checked).length;
  // Names the Deals widget dims in the weekly ad (already on the list).
  const listItemNames = useMemo(() => items.map((i) => i?.item_name).filter(Boolean), [items]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-xl">Loading...</div>
      </div>
    );
  }

  // Lab-type lists get the clean dedicated view — no dashboard widgets
  if (activeList && activeList.list_type === 'lab') {
    return (
      <PageTransition>
        <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex">
          <div data-tutorial="sidebar">
            <Sidebar onAction={(action) => {
              if (action === 'stores') setShowStoreManager(true);
              else if (action === 'share') setShowShare(true);
              else if (action === 'notepad') openNotepad();
            }} />
          </div>
          <div className="flex-1 min-w-0">
            <LabList
              list={activeList}
              items={items}
              labLists={(lists || []).filter((l) => l.list_type === 'lab')}
              onSelectList={(l) => {
                setActiveList(l);
                if (l?.id === activeList?.id) {
                  // Same list (e.g. rename) — merge into the switcher, don't refetch items
                  setLists((prev) => prev.map((x) => (x.id === l.id ? { ...x, ...l } : x)));
                } else if (l?.id) {
                  loadListItems(l.id);
                }
              }}
              onCheck={handleCheckItem}
              onDelete={deleteItem}
              onRefresh={() => loadListItems(activeList.id)}
              onBack={() => {
                const general = (lists || []).find((l) => l.list_type !== 'lab' && l.status === 'active')
                  || (lists || []).find((l) => l.list_type !== 'lab');
                if (general) setActiveList(general);
              }}
            />
          </div>
        </div>
      </PageTransition>
    );
  }

  // ---- Widget zones (dashboard-main / dashboard-sidebar) ------------
  // Any widget can live in either column; order + zone persist per user.
  const isWidgetAvailable = (wid) => {
    switch (wid) {
      case 'admin-live-stats': return !!user?.isAdmin;
      case 'world-time': return !!user?.isAdmin;
      case 'list-recipes': return !!activeList;
      case 'looking-for-next': return items.length > 0 && !!getNextItem();
      case 'item-search':
      case 'list-actions': return items.length > 0;
      default: return true;
    }
  };
  // widget-tuning unlock — zones the user never arranged get ordered by
  // their own widget-use counts instead of schema defaults. Manual
  // arrangements always win (hasSavedOrder guard).
  const tuneByUsage = (ids, groupId) => (
    unlocks['widget-tuning'] && myUsage && !hasSavedOrder(groupId)
      ? [...ids].sort((a, b) => (myUsage.widgets?.[b] || 0) - (myUsage.widgets?.[a] || 0))
      : ids
  );
  const mainWidgets = tuneByUsage(mainOrder, 'dashboard-main').filter(isWidgetAvailable);
  const sidebarWidgets = tuneByUsage(sidebarOrder, 'dashboard-sidebar').filter(isWidgetAvailable);

  const handleWidgetDragEnd = (result) => {
    const { source, destination, draggableId, type } = result;
    if (!destination || type !== 'widget') return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;
    const orderFor = (z) => (z === 'dashboard-sidebar' ? sidebarWidgets : mainWidgets);
    const srcIds = [...orderFor(source.droppableId)];
    const dstIds = source.droppableId === destination.droppableId ? srcIds : [...orderFor(destination.droppableId)];
    srcIds.splice(source.index, 1);
    dstIds.splice(destination.index, 0, draggableId);
    reorderWidgets(source.droppableId, srcIds);
    if (dstIds !== srcIds) reorderWidgets(destination.droppableId, dstIds);
    trackWidget(draggableId, 'move', { from: source.droppableId, to: destination.droppableId });
  };

  // Quick-move arrows — click-to-move alternative to dragging.
  // up/down reorder within the widget's column; left/right hop columns
  // (sidebar lives right of main on wide screens).
  const moveWidget = (wid, dir) => {
    if (widgetLocked(wid)) return; // locked widgets don't move
    const inSidebar = sidebarWidgets.includes(wid);
    const zone = inSidebar ? 'dashboard-sidebar' : 'dashboard-main';
    const ids = inSidebar ? [...sidebarWidgets] : [...mainWidgets];
    const i = ids.indexOf(wid);
    if (i < 0) return;

    if (dir === 'up' || dir === 'down') {
      const j = dir === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      reorderWidgets(zone, ids);
      trackWidget(wid, 'move', { dir, zone });
      return;
    }

    // Column hop — 'left' = toward main, 'right' = toward sidebar.
    const toSidebar = dir === 'right';
    if (toSidebar === inSidebar) return; // already at that edge
    const dstZone = toSidebar ? 'dashboard-sidebar' : 'dashboard-main';
    const dstIds = toSidebar ? [...sidebarWidgets] : [...mainWidgets];
    ids.splice(i, 1);
    dstIds.splice(Math.min(i, dstIds.length), 0, wid);
    reorderWidgets(zone, ids);
    reorderWidgets(dstZone, dstIds);
    trackWidget(wid, 'move', { dir, from: zone, to: dstZone });
  };

  // Widget drawer actions — zone hop (or place a widget that lives in
  // neither column yet), scroll-to, and full layout reset.
  const moveToZone = (wid) => {
    const inSidebar = sidebarOrder.includes(wid);
    const inMain = mainOrder.includes(wid);
    if (!inSidebar && !inMain) {
      reorderWidgets('dashboard-sidebar', [...sidebarOrder, wid]);
      trackWidget(wid, 'move', { dir: 'place', to: 'dashboard-sidebar' });
      return;
    }
    moveWidget(wid, inSidebar ? 'left' : 'right');
  };

  const locateWidget = (wid) => {
    if (isHidden(wid)) unhide(wid);
    setWidgetDrawerOpen(false);
    requestAnimationFrame(() => {
      document.querySelector(`[data-hidable-widget="${wid}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const resetLayout = () => {
    confirm('Reset widget layout to default and unhide all widgets?', () => {
      resetWidgetOrder('dashboard-main');
      resetWidgetOrder('dashboard-sidebar');
      unhideAll();
    }, null, 'Reset Layout');
  };

  // Which arrows a widget's move pad should enable.
  const movesFor = (wid) => {
    const inSidebar = sidebarWidgets.includes(wid);
    const ids = inSidebar ? sidebarWidgets : mainWidgets;
    const i = ids.indexOf(wid);
    return {
      up: i > 0,
      down: i > -1 && i < ids.length - 1,
      left: inSidebar,
      right: !inSidebar,
    };
  };

  // renderWidget — one case per widget id; returns the block's JSX
  // without its HidableWidget wrapper (DraggableWidget supplies it).
  const renderWidget = (wid) => {
    switch (wid) {
      case 'admin-live-stats':
        return <AdminStatsStrip />;
      case 'world-time':
        return <WorldTimeWidget />;
      case 'deals':
        return (
          <DealsWidget
            listStoreName={activeList?.store_name}
            listItemNames={listItemNames}
            onQuickAdd={handleQuickAddAdItem}
          />
        );
      case 'add-items':
        return (
              <div className="mb-6 p-6 rounded-xl bg-gradient-to-br from-primary-50 to-blue-50 dark:from-primary-900/20 dark:to-blue-900/20 border-2 border-primary-300 dark:border-primary-600 shadow-lg">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center">
                    <div className="w-10 h-10 rounded-full bg-primary-500 flex items-center justify-center mr-3">
                      <Plus className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-gray-900 dark:text-white">Add items</h3>
                      <p className="text-sm text-gray-600 dark:text-gray-400">Type a name — smart suggestions fill in price, size and icon</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {/* Action chips — labeled, draggable to rearrange; order
                        persists per user (additems-chips group). Reorder is
                        self-contained so it works inside the widget zone. */}
                    <Reorder.Group
                      as="div"
                      axis="x"
                      values={addItemsChips}
                      onReorder={(ids) => reorderWidgets('additems-chips', ids)}
                      className="flex items-center gap-1.5"
                    >
                      {addItemsChips.map((chipId) => (
                        <Reorder.Item
                          as="div"
                          key={chipId}
                          value={chipId}
                          whileDrag={{ scale: 1.05, zIndex: 30 }}
                        >
                          {chipId === 'shortcuts' && (
                            <WidgetChip
                              icon={Zap}
                              label="Shortcuts"
                              color="indigo"
                              onClick={() => setShowItemShortcuts(true)}
                              title="Item Shortcuts — learned & unlearned items, press / anywhere. Drag to rearrange."
                            />
                          )}
                          {chipId === 'learn-prices' && (
                            <WidgetChip
                              icon={DollarSign}
                              label="Prices"
                              color="yellow"
                              onClick={() => setShowPriceLearning(true)}
                              title="Learn prices. Drag to rearrange."
                            />
                          )}
                        </Reorder.Item>
                      ))}
                    </Reorder.Group>
                    <button
                      onClick={() => setAddItemsMinimized(!addItemsMinimized)}
                      className="p-2 hover:bg-primary-100 dark:hover:bg-primary-800 rounded-lg transition-colors"
                      title={addItemsMinimized ? "Expand" : "Minimize"}
                    >
                    {addItemsMinimized ? (
                      <ChevronDown className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                    ) : (
                      <ChevronUp className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                    )}
                    </button>
                  </div>
                </div>
              
              {!addItemsMinimized && (
              <form onSubmit={addItem}>
                <div className="mb-4">
                  <div className="relative">
                    <AnimatePresence>
                    {newItemIcon && (
                      <motion.span
                        key={newItemIcon}
                        // framer-motion owns transform — centering must be a
                        // motion value (y:'-50%'), not a Tailwind translate.
                        initial={{ scale: 0, rotate: -90, y: '-50%' }}
                        animate={{ scale: 1, rotate: 0, y: '-50%' }}
                        exit={{ scale: 0, opacity: 0, y: '-50%' }}
                        transition={{ type: 'spring', stiffness: 300, damping: 15 }}
                        className="absolute left-3 top-1/2 text-2xl pointer-events-none z-10 leading-none"
                      >
                        {isImageIcon(newItemIcon) ? (
                          <img src={newItemIcon} alt="" className="w-7 h-7 rounded object-cover" />
                        ) : newItemIcon}
                      </motion.span>
                    )}
                    </AnimatePresence>
                    <AutocompleteInput
                      value={newItemName}
                      store={activeList?.store_name || ''}
                      data-tutorial="add-item-input"
                      proactiveItems={suggestions
                        .filter(s => !items.some(i => (i.item_name || '').toLowerCase() === (s.item || '').toLowerCase()))
                        .slice(0, 6)
                        .map(s => ({ name: s.item, icon: s.icon }))}
                      onEnter={() => addItem({ preventDefault: () => {} })}
                      getSuggestionIcon={(name) => {
                        const pref = itemPreferences.find(p => p.name?.toLowerCase() === name.toLowerCase());
                        return getLearnedIcon(name) || pref?.preferred_icon || detectIcon(name) || '';
                      }}
                      onChange={(e) => {
                      const value = e.target.value;
                      // '/' as the first keystroke opens Item Shortcuts
                      if (value === '/' || (value.startsWith('/') && !newItemName)) {
                        setNewItemName('');
                        setSearchQuery('');
                        setShowItemShortcuts(true);
                        return;
                      }
                      setNewItemName(value);
                      setSearchQuery(value);
                      
                      // Clear icon if input is empty
                      if (!value.trim()) {
                        setNewItemIcon('');
                      }
                      
                      // Auto-fill learned preferences when user types
                      if (value.length >= 3) {
                        const learnedIconValue = getLearnedIcon(value);
                        const learnedPriceValue = getLearnedPrice(value);
                        const detectedCat = detectCategory(value);
                        const detectedIconValue = detectIcon(value);
                        
                        console.log('Icon detection for:', value, {
                          learned: learnedIconValue,
                          detected: detectedIconValue,
                          final: learnedIconValue || detectedIconValue || ''
                        });
                        
                        // Always update icon when typing (prefer learned, fallback to detected)
                        setNewItemIcon(learnedIconValue || detectedIconValue || '');
                        
                        if (learnedPriceValue !== null && !newItemPrice) {
                          setNewItemPrice(learnedPriceValue.toString());
                        }
                        
                        if (!newItemCategory && detectedCat) {
                          setNewItemCategory(detectedCat);
                        }
                      }
                    }}
                    onSelect={(value) => {
                      setNewItemName(value);
                      setSearchQuery(value);
                      
                      // Find item in preferences
                      const preference = itemPreferences.find(
                        p => p.name.toLowerCase() === value.toLowerCase()
                      );
                      
                      if (preference) {
                        // Use saved preferences
                        console.log('Found preference:', preference);
                        if (preference.preferred_icon) setNewItemIcon(preference.preferred_icon);
                        if (preference.average_price && !manualPriceSet) {
                          setNewItemPrice(preference.average_price.toString());
                        }
                        if (preference.category) setNewItemCategory(preference.category);
                        // Set quantity as integer
                        const qty = preference.preferred_quantity ? Math.floor(preference.preferred_quantity) : 1;
                        setNewItemQuantity(qty.toString());
                        if (preference.preferred_unit) setNewItemSize(preference.preferred_unit);
                      } else {
                        // Fallback to local learning and detection
                        const learnedIconValue = getLearnedIcon(value);
                        const learnedPriceValue = getLearnedPrice(value);
                        const detectedCat = detectCategory(value);
                        const detectedIconValue = detectIcon(value);
                      
                        setNewItemIcon(learnedIconValue || detectedIconValue || '');
                        if (learnedPriceValue !== null && !manualPriceSet) {
                          setNewItemPrice(learnedPriceValue.toString());
                        }
                        setNewItemCategory(detectedCat || '');
                      }
                    }}
                    onAutoFill={() => {
                      // Set quantity to 1 when autofilling from dropdown
                      if (!newItemQuantity) {
                        setNewItemQuantity('1');
                      }
                    }}
                    previousItems={[
                      ...itemPreferences.map(p => p.name),
                      ...searchResults.map(r => r.name)
                    ]}
                    placeholder="Type item name..."
                    className={`input-field ${newItemIcon ? 'pl-12' : 'pl-4'}`}
                  />
                  </div>
                </div>

                {searchResults.length > 0 && false && (
                  <div className="mb-4 bg-gray-50 dark:bg-gray-800 rounded-lg p-3 space-y-2 border border-gray-200 dark:border-gray-700">
                    {searchResults.slice(0, 5).map((result) => (
                      <div
                        key={result.id}
                        className="flex items-center justify-between p-2 bg-white dark:bg-gray-700 rounded hover:bg-primary-50 dark:hover:bg-gray-600 transition-colors"
                      >
                        <div
                          onClick={() => {
                            const itemName = result.name;
                            setNewItemName(itemName);
                            setNewItemQuantity(result.preferred_quantity || result.typical_quantity || '1');
                            setNewItemSize(result.preferred_unit || result.typical_unit || '');
                            setNewItemCategory(result.category || '');
                            
                            // Check learned preferences first, then fallback to result data
                            const learnedIconValue = getLearnedIcon(itemName);
                            const learnedPriceValue = getLearnedPrice(itemName);
                            
                            setNewItemIcon(learnedIconValue || result.icon || '');
                            if (!manualPriceSet) {
                              setNewItemPrice(learnedPriceValue !== null ? learnedPriceValue.toString() : (result.average_price || ''));
                            }
                            
                            setSearchQuery('');
                            setSearchResults([]);
                          }}
                          className="flex-1 cursor-pointer"
                        >
                          <span className="font-medium">
                            {result.icon && <span className="mr-2">{result.icon}</span>}
                            {result.name}
                          </span>
                        </div>
                        <div className="flex items-center space-x-2">
                          <span className="text-sm text-gray-500 dark:text-gray-400">
                            {result.total_purchases ? `Bought ${result.total_purchases}x` : 'New'}
                          </span>
                          {result.total_purchases > 0 && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                ask(
                                  `Delete "${result.name}" from history?`,
                                  [
                                    {
                                      label: 'Delete',
                                      onClick: () => deleteItemHistory(result.id),
                                      color: 'bg-red-500 hover:bg-red-600 text-white'
                                    },
                                    {
                                      label: 'Cancel',
                                      variant: 'outline'
                                    }
                                  ],
                                  'Delete Item History'
                                );
                              }}
                              className="p-1 text-red-500 hover:text-red-700 dark:hover:text-red-400 transition-colors"
                              title="Delete from history"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Purchase advisor — "already have / just bought / on schedule" hints */}
                <AnimatePresence>
                  {itemAdvice && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden mb-3"
                    >
                      <div className={`flex items-start gap-2 rounded-lg border-2 px-3 py-2 text-xs ${
                        itemAdvice.verdict === 'skip'
                          ? 'border-blue-300 bg-blue-50 dark:bg-blue-900/20 dark:border-blue-700 text-blue-800 dark:text-blue-300'
                          : itemAdvice.verdict === 'caution'
                          ? 'border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                          : 'border-green-300 bg-green-50 dark:bg-green-900/20 dark:border-green-700 text-green-800 dark:text-green-300'
                      }`}>
                        {itemAdvice.verdict === 'buy'
                          ? <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                          : <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />}
                        <div className="flex-1">
                          {itemAdvice.reasons.map((r, i) => (
                            <p key={i}>{r}</p>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setItemAdvice(null)}
                          className="flex-shrink-0 p-0.5 opacity-60 hover:opacity-100"
                          title="Dismiss"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <input
                    type="text"
                    value={newItemQuantity}
                    onChange={(e) => setNewItemQuantity(e.target.value)}
                    placeholder="Qty (e.g., 2, 1.5)"
                    className="input-field"
                  />
                  <input
                    type="text"
                    value={newItemSize}
                    onChange={(e) => setNewItemSize(e.target.value)}
                    placeholder="Size (e.g., 1lb, 16oz)"
                    className="input-field"
                  />
                  <div className="relative">
                    <input
                      type="text"
                      value={newItemPrice}
                      onFocus={() => {
                        // Only show numpad on mobile/tablet
                        if (isMobile || isTablet) {
                          setShowPriceNumpad(true);
                        }
                      }}
                      onChange={(e) => {
                        setNewItemPrice(e.target.value);
                        setManualPriceSet(true); // Mark that user manually changed price
                      }}
                      placeholder="Price (e.g., 3.99)"
                      className="input-field"
                      readOnly={isMobile || isTablet}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setAddCatAnchor({ cx: r.left + r.width / 2, top: r.top, bottom: r.bottom });
                    }}
                    title="Pick category"
                    className={`input-field flex items-center justify-between gap-1 whitespace-nowrap cursor-pointer hover:border-primary-400 dark:hover:border-primary-500 transition-colors ${
                      newItemCategory ? '' : 'tap-affordance'
                    }`}
                  >
                    {newItemCategory ? (
                      <span className="truncate">{getCategoryIcon(newItemCategory)} {newItemCategory}</span>
                    ) : (
                      <span className="text-gray-400 dark:text-gray-500">Category</span>
                    )}
                    <ChevronDown className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </button>
                  <button 
                    ref={addButtonRef}
                    type="submit" 
                    className="btn-primary flex items-center justify-center"
                  >
                    <Plus className="w-5 h-5 mr-1" />
                    Add
                  </button>
                </div>
              </form>
              )}
              
              {/* Animated category picker for the add-item form */}
              {addCatAnchor !== undefined && (
                <QuickCategoryPicker
                  itemName={newItemName}
                  currentCategory={newItemCategory}
                  anchor={addCatAnchor}
                  onSelect={(name) => setNewItemCategory(name)}
                  onClose={() => setAddCatAnchor(undefined)}
                />
              )}

              {/* Price Numpad Modal */}
              {showPriceNumpad && (isMobile || isTablet) && (
                <Portal><div className="fixed inset-0 z-[100] flex items-center justify-center">
                  {/* Backdrop */}
                  <div 
                    className="absolute inset-0 bg-black/10"
                    onClick={() => setShowPriceNumpad(false)}
                  />
                  
                  {/* Numpad */}
                  <div className="relative z-[101]">
                    <CustomNumberPad
                      value={newItemPrice}
                      onChange={(value) => {
                        setNewItemPrice(value);
                        setManualPriceSet(true);
                      }}
                      device={isMobile ? 'mobile' : 'tablet'}
                      onSave={() => setShowPriceNumpad(false)}
                      onCancel={() => setShowPriceNumpad(false)}
                      maxDigits={6}
                    />
                  </div>
                </div></Portal>
              )}
              </div>
        );
      case 'list-recipes':
        return activeList ? <ShoppingListRecipes listId={activeList.id} /> : null;
      case 'looking-for-next':
        return (
          <>
              {/* Next Item Suggestion - Smart aisle-based */}
              {!hideNextItem && items.length > 0 && (() => {
                const nextItem = getNextItem();
                const sameAisleItems = nextItem ? getSameAisleItems(nextItem) : [];
                return nextItem ? (
                  <div data-tutorial="looking-for-next">
                    <NextItemSuggestion 
                    nextItem={nextItem} 
                    sameAisleItems={sameAisleItems}
                    onCheck={(item) => handleCheckItem(item || nextItem)}
                    onCopyMove={(item) => handleCopyMove(item || nextItem)}
                    onCycle={cycleNextItem}
                    onSkip={skipNextItem}
                    onHide={() => setHideNextItem(true)}
                    onJumpToItem={() => scrollToItem(nextItem.id)}
                    onEdit={(item) => setEditingNextItem(item || nextItem)}
                    onBack={skippedItemsHistory.length > 0 ? goBack : null}
                    onUndo={deletedItemsHistory.length > 0 ? undoRemove : null}
                    onQuantityChange={handleQuantityChange}
                    onUnitChange={handleUnitChange}
                    onToggleSplurge={handleToggleSplurge}
                    onDeferItem={handleDeferItem}
                    peekNextItem={getPeekNextItem()}
                    storeName={activeList?.store_name}
                    onAddNote={handleAddNote}
                    onRemoveNote={removeNote}
                    onMarkUnavailable={handleMarkUnavailable}
                    onChangeStore={handleChangeStore}
                    onIconChange={async (item, icon) => {
                      try {
                        await shoppingAPI.updateItem(activeList.id, item.id, { item_icon: icon });
                        learnIcon(item.item_name, icon);
                        await loadListItems(activeList.id);
                      } catch (e) {
                        console.error('Error updating icon:', e);
                        error('Failed to update icon. Please try again.');
                      }
                    }}
                    triggerCheckmarkAnimation={triggerCheckmarkAnimation}
                    triggerFlyingAnimation={triggerFlyingAnimation}
                    onPriceUpdate={handlePriceUpdate}
                    tripTotal={checkedTotal}
                    listTotal={totalCost}
                    progressChecked={checkedCount}
                    progressTotal={items.length}
                    categories={categories}
                    onCategoryChange={async (item, cat) => {
                      try {
                        await shoppingAPI.updateItem(activeList.id, item.id, { category: cat });
                        await loadListItems(activeList.id);
                        success(`"${item.item_name}" moved to ${cat}`);
                      } catch (e) {
                        console.error('Error updating category:', e);
                        error('Failed to update category. Please try again.');
                      }
                    }}
                  />
                                      </div>
                ) : null;
              })()}
              
              {/* Show button to re-enable Looking for Next if hidden */}
              {hideNextItem && items.length > 0 && getNextItem() && (
                <div className="mb-6">
                  <button
                    onClick={() => {
                      setHideNextItem(false);
                      setSkippedItems([]);
                    }}
                    className="w-full py-3 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 border-2 border-green-500 rounded-lg hover:bg-green-200 dark:hover:bg-green-900/50 transition-all flex items-center justify-center gap-2 font-semibold"
                  >
                    <ArrowRight className="w-5 h-5" />
                    Show Looking for Next Feature
                  </button>
                </div>
              )}
          </>
        );
      case 'smart-suggestions':
        return (
                <div className="mb-6">
                  <StoreUsuals
                    storeName={activeList?.store_name}
                    items={items}
                    onAdd={addSuggestion}
                  />
                  <SmartSuggestions
                    suggestions={suggestions}
                    removedItems={removedItems}
                    onAddSuggestion={addSuggestion}
                    advisor={priceAdvisor}
                    storeName={activeList?.store_name}
                  />
                </div>
        );
      case 'item-search':
        return (
                <div className="mb-6">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
                    <input
                      type="text"
                      value={itemSearchQuery}
                      onChange={(e) => setItemSearchQuery(e.target.value)}
                      placeholder="Search items in your list..."
                      className="w-full pl-10 pr-4 py-3 border-2 border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:border-primary-500 dark:focus:border-primary-400 focus:ring-2 focus:ring-primary-200 dark:focus:ring-primary-800 transition-all"
                    />
                    {itemSearchQuery && (
                      <button
                        onClick={() => setItemSearchQuery('')}
                        className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                  {itemSearchQuery && (
                    <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
                      Found {getFilteredItems().length} of {items.length} items
                    </p>
                  )}
                  {/* search-tuning unlock — your frequent past searches as quick chips */}
                  {unlocks['search-tuning'] && !itemSearchQuery && (myUsage?.queries?.length > 0) && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {myUsage.queries.slice(0, 5).map((q) => (
                        <button
                          key={q.q} type="button"
                          onClick={() => { setItemSearchQuery(q.q); track('search.chip', { q: q.q }); }}
                          className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-300 border border-primary-200 dark:border-primary-800/50 hover:bg-primary-100 dark:hover:bg-primary-900/40 hover:scale-105 active:scale-95 transition-all"
                        >
                          {q.q}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
        );
      case 'item-list':
        return (
              <ItemList
                items={getFilteredItems()}
                ghostItems={suggestions}
                onGhostAdd={addSuggestion}
                onToggleCheck={handleCheckItem}
                onDelete={deleteItem}
                onCopyMove={handleCopyMove}
                triggerAnimation={triggerFlyingAnimation}
                nextItemId={getNextItem()?.id}
                hideCategories={hideCategories}
                onToggleCategories={setListViewMode}
                storeName={activeList?.store_name}
                onLookForThis={handleLookForThis}
                onQuantityChange={handleQuantityChange}
                onPriceUpdate={handlePriceUpdate}
                onAisleChange={handleAisleChange}
                onUnitChange={handleUnitChange}
                onToggleSplurge={handleToggleSplurge}
                onEdit={async (updatedItem) => {
                  try {
                    console.log('Updating item:', updatedItem);
                    console.log('Icon being sent:', updatedItem.item_icon);
                    
                    const updateData = {
                      item_name: updatedItem.item_name,
                      quantity: updatedItem.quantity,
                      unit: updatedItem.unit,
                      price: updatedItem.price,
                      category: updatedItem.category,
                      item_icon: updatedItem.item_icon,
                      notes: updatedItem.notes
                    };
                    
                    console.log('Update payload:', updateData);
                    
                    const response = await shoppingAPI.updateItem(activeList.id, updatedItem.id, updateData);
                    console.log('Update response:', response.data);
                    
                    // Learn the user's icon choice
                    if (updatedItem.item_icon && updatedItem.item_name) {
                      learnIcon(updatedItem.item_name, updatedItem.item_icon);
                    }
                    
                    // Learn the price
                    if (updatedItem.price && updatedItem.item_name) {
                      learnPrice(updatedItem.item_name, parseFloat(updatedItem.price));
                    }
                    
                    // Force reload list items to show updated icon
                    await loadListItems(activeList.id);
                    await loadItemPreferences();
                    
                    // Force a re-render by updating state
                    setItems(prevItems => [...prevItems]);
                  } catch (error) {
                    console.error('Error updating item:', error);
                    error('Failed to update item. Please try again.');
                  }
                }}
              />
        );
      case 'list-actions':
        return (
                <div className="mt-6 space-y-2">
                  <button
                    onClick={completeList}
                    className="w-full btn-primary flex items-center justify-center"
                  >
                    <Check className="w-5 h-5 mr-2" />
                    Complete Shopping Trip
                  </button>
                  <button
                    onClick={saveListAsTemplate}
                    className="w-full btn-secondary flex items-center justify-center text-sm"
                  >
                    <Save className="w-4 h-4 mr-2" />
                    Save as Template
                  </button>
                </div>
        );
      case 'animated-cart':
        return <AnimatedCart items={getSortedItems()} sortedByZone={smartSort} />;
      case 'budget-tracker':
        return (
          <div data-tutorial="budget-tracker">
            <BudgetTracker items={items} totalCost={totalCost} listId={activeList?.id} />
          </div>
        );
      case 'leveling':
        return <LevelingSystem userId={user?.id || user?.username} />;
      case 'pantry-quick-view':
        return (
<div className="card">
                      <PantryQuickView
                        pantryItems={inventory}
                        onAddToList={async (itemData) => {
                          if (!activeList) {
                            warning('Please create or select a shopping list first');
                            return;
                          }
                          try {
                            await shoppingAPI.addItem(activeList.id, itemData);
                            await loadListItems(activeList.id);
                            if (window.addXP) {
                              window.addXP(XP_REWARDS.ADD_ITEM, 'Added item from pantry');
                              showXPNotification(XP_REWARDS.ADD_ITEM, 'Added from pantry!');
                            }
                          } catch (error) {
                            console.error('Error adding item from pantry:', error);
                          }
                        }}
                        onViewPantry={() => navigate('/pantry-new-v2')}
                        onDeleteItem={async (itemId) => {
                          try {
                            await inventoryAPI.deleteItem(itemId);
                            await loadInventory();
                            success('Item removed from inventory');
                          } catch (error) {
                            console.error('Error deleting item:', error);
                            error('Failed to delete item');
                          }
                        }}
                        onClearAll={() => {
                          confirmDelete(
                            'Clear All Inventory?',
                            'This will permanently delete all items from your Pantry, Fridge, and Freezer. This action cannot be undone.',
                            async () => {
                              try {
                                await inventoryAPI.clearAll();
                                await loadInventory();
                                success('All items cleared from inventory');
                              } catch (err) {
                                console.error('Error clearing inventory:', err);
                                error('Failed to clear inventory');
                              }
                            }
                          );
                        }}
                      />
                    </div>
        );
      default:
        return null;
    }
  };

  return (
    <PageTransition>
      {/* AVE Editor Mode Indicator */}
      <EditorModeIndicator isActive={isEditorActive} targetArea="Dashboard & Widgets" />
      
      {/* AVE (Admin Visual Editor) Toolbar - Shows when editor is active */}
      <EditorToolbar />
      
      {/* AVE Properties Panel - Shows when widget is selected */}
      <PropertiesPanel />
      
      <div ref={rootRef} className="min-h-screen bg-gray-50 dark:bg-gray-900 flex">
        {/* Sidebar Navigation */}
        <div data-tutorial="sidebar">
          <Sidebar onAction={(action) => {
            if (action === 'stores') setShowStoreManager(true);
            else if (action === 'share') setShowShare(true);
            else if (action === 'notepad') openNotepad();
          }} />
        </div>

        {/* Main Content */}
        <div className="flex-1 min-w-0">
          {/* Simple Top Bar for Notifications and Logout */}
          <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 pl-16 pr-2 sm:px-4 py-2 sm:py-3 flex items-center justify-between">
            {/* Version Indicator - Left Side (with padding for mobile menu button) */}
            {hasFeature('changelog') && (
            <button
              onClick={() => setShowChangelog(true)}
              className="flex items-center space-x-2 text-xs sm:text-sm hover:bg-gray-100 dark:hover:bg-gray-700 px-2 py-1 rounded-lg transition-colors"
              title="View Changelog & Features"
            >
              <div className="flex items-center space-x-1 px-2 py-1 rounded-lg bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300">
                <CheckCircle className="w-3 h-3 sm:w-4 sm:h-4" />
                <span className="font-medium hidden sm:inline">v{versionInfo.version}</span>
              </div>
            </button>
            )}

            {/* User-facing updates are handled solely by the UpdateBanner
                popup (build-hash change → "Update now" reload). */}

            {/* AVE (Admin Visual Editor) Toggle - Admin Only */}
            {user?.isAdmin && (
              <button
                onClick={toggleEditor}
                className={`flex items-center space-x-1 sm:space-x-2 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg transition-all duration-200 ${
                  isEditorActive
                    ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 hover:bg-purple-200 dark:hover:bg-purple-900/50'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
                title={isEditorActive ? 'AVE (Admin Visual Editor) ON' : 'AVE (Admin Visual Editor) OFF'}
              >
                <Wand2 className={`w-4 h-4 sm:w-5 sm:h-5 ${isEditorActive ? 'animate-pulse' : ''}`} />
                <span className="hidden md:inline font-medium text-sm">
                  {isEditorActive ? 'AVE' : 'AVE'}
                </span>
              </button>
            )}

            {/* Right Side - Help, Cache, Optimization Toggle, Notifications and Logout */}
            <div className="flex items-center space-x-2 sm:space-x-4" data-tutorial="top-toolbar">
              {/* Help Button */}
              <HelpButton userId={user?.id || user?.username} />

              {/* Beta features tour — admins + beta testers; BetaPinLayer
                  listens for beta:openGuide and replays the spotlight tour */}
              {(user?.isAdmin || user?.is_admin || user?.isBetaTester || user?.is_beta_tester) && (
                <button
                  onClick={() => window.dispatchEvent(new CustomEvent('beta:openGuide'))}
                  className="flex items-center space-x-1 sm:space-x-2 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-red-500 hover:bg-red-600 text-white transition-all duration-200 shadow-md hover:shadow-lg"
                  title="Beta features tour"
                >
                  <FlaskConical className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span className="hidden sm:inline font-medium text-sm">Beta</span>
                </button>
              )}
              
              {/* Cache Refresh Button — gated: admins can hide from beta testers */}
              {hasFeature('clear_cache') && (
              <button
                onClick={() => {
                  confirm('Clear app cache and reload?', () => {
                    // Preserve auth token and user data
                    const token = localStorage.getItem('token');
                    const userId = localStorage.getItem('userId');
                    const username = localStorage.getItem('username');
                    
                    // Clear everything
                    localStorage.clear();
                    sessionStorage.clear();
                    
                    // Restore auth data
                    if (token) localStorage.setItem('token', token);
                    if (userId) localStorage.setItem('userId', userId);
                    if (username) localStorage.setItem('username', username);
                    
                    // Reload
                    window.location.reload();
                  }, null, 'Clear Cache');
                }}
                className="p-2 bg-blue-500 hover:bg-blue-600 text-white rounded-lg transition-colors"
                title="Clear Cache & Reload (preserves login)"
              >
                <RefreshCw className="w-5 h-5" />
              </button>
              )}
              
              {/* Console Viewer (for debugging on tablets) — gated */}
              {hasFeature('console_viewer') && <ConsoleViewer />}
              
              {/* Widget picker — browse/show/hide/rezone every widget */}
              <button
                onClick={() => setWidgetDrawerOpen(true)}
                className="flex items-center space-x-1 sm:space-x-2 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-all duration-200"
                title="Manage widgets"
              >
                <Grid className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="hidden md:inline font-medium text-sm">Widgets</span>
              </button>

              {/* Optimization Mode Toggle */}
              <button
                onClick={toggleOptimization}
                className={`flex items-center space-x-1 sm:space-x-2 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg transition-all duration-200 ${
                  optimizationMode
                    ? 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 hover:bg-yellow-200 dark:hover:bg-yellow-900/50'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
                title={optimizationMode ? 'Optimization Mode ON (Faster Performance)' : 'Optimization Mode OFF (Full Features)'}
              >
                <Zap className={`w-4 h-4 sm:w-5 sm:h-5 ${optimizationMode ? 'animate-pulse' : ''}`} />
                <span className="hidden md:inline font-medium text-sm">
                  {optimizationMode ? 'Optimized' : 'Full Mode'}
                </span>
              </button>
              
              <NotificationCenter />
              <button
                onClick={logout}
                className="flex items-center space-x-1 sm:space-x-2 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all duration-200"
                title="Logout"
              >
                <LogOut className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="hidden sm:inline font-medium text-sm">Logout</span>
              </button>
            </div>
          </div>

          <main className="p-4 lg:p-8">
            <div className="max-w-7xl mx-auto">
              <DragDropContext onDragEnd={handleWidgetDragEnd}>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <EditableContainer
              isEditorActive={isEditorActive}
              componentName="Dashboard"
              onSelect={() => selectWidget('dashboard', 'dashboard')}
              isSelected={selectedWidget?.id === 'dashboard'}
            >
              <div 
                className="card"
                style={{
                  backgroundColor: dashboardProps.backgroundColor || undefined,
                  borderRadius: dashboardProps.borderRadius ? `${dashboardProps.borderRadius}px` : undefined
                }}
              >
              {/* Shopping List Header */}
              {(dashboardProps.showHeader !== false) && (
              <div className={dashboardProps.compactMode ? 'mb-3' : 'mb-6'}>
                {/* Title and Dropdown Row */}
                {(dashboardProps.showListSelector !== false) && (
                <div className={`flex items-center justify-between ${dashboardProps.compactMode ? 'mb-2' : 'mb-4'}`}>
                  {/* Wraps on phones/tablets — the selector drops to a full-width row
                      instead of overflowing the card edge */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 flex-1 min-w-0">
                    <h2 className="text-lg sm:text-xl font-semibold text-gray-900 dark:text-white shrink-0">Shopping List</h2>
                    {lists.length > 0 && (
                      <div data-tutorial="list-dropdown" className="min-w-0 flex-1 basis-48 sm:max-w-xs">
                        <CustomDropdownList
                          items={lists}
                          value={activeList}
                          onChange={(list) => setActiveList(list)}
                          renderValue={(list) => (
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="truncate">{list.name} ({list.item_count || 0} items)</span>
                              {list.id === activeList?.id && items.length > 0 && (
                                <span className={`flex-shrink-0 text-xs font-bold px-2 py-0.5 rounded-full border ${
                                  checkedCount === items.length
                                    ? 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 border-green-300 dark:border-green-700'
                                    : checkedCount > 0
                                    ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700'
                                    : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300 border-gray-300 dark:border-gray-600'
                                }`}>
                                  {checkedCount}/{items.length}
                                </span>
                              )}
                            </span>
                          )}
                          renderItem={(list) => (
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex flex-col min-w-0">
                                <span className="font-medium truncate">{list.name}</span>
                                <span className="text-xs text-gray-500 dark:text-gray-400">
                                  {list.item_count || 0} items
                                </span>
                              </div>
                              {/* role="button" span, not <button>: renderItem sits
                                  inside the dropdown's own <button> — nesting a real
                                  one is invalid HTML. stopPropagation keeps the row
                                  from also selecting the list. */}
                              {lists.length > 1 && (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    deleteList(list.id);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      deleteList(list.id);
                                    }
                                  }}
                                  className="tap-target p-1 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-900/30 transition-colors flex-shrink-0"
                                  title={`Delete "${list.name}"`}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </div>
                          )}
                          searchable={lists.length > 5}
                          searchPlaceholder="Search lists..."
                          onAddNew={() => setShowNewListModal(true)}
                          addNewLabel="New List"
                          menuFooter={(close) => (
                            <div className="py-1">
                              <button
                                type="button"
                                onClick={() => { close(); setSmartSort(!smartSort); }}
                                className={`w-full px-4 py-2.5 flex items-center gap-2 text-sm transition-colors ${
                                  smartSort
                                    ? 'text-primary-700 dark:text-primary-300 bg-primary-50 dark:bg-primary-900/20'
                                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50'
                                }`}
                              >
                                <ArrowUpDown className="w-4 h-4" />
                                {smartSort
                                  ? (activeList?.store_name ? `Sorted by ${activeList.store_name} aisles` : 'Sorted by store layout')
                                  : (activeList?.store_name ? `Sort by ${activeList.store_name} aisles` : 'Sort by store layout')}
                              </button>
                              <button
                                type="button"
                                onClick={() => { close(); setListViewMode(!hideCategories); }}
                                className="w-full px-4 py-2.5 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                              >
                                {hideCategories ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                                {hideCategories ? 'Show categories' : 'Hide categories'}
                              </button>
                              <button
                                type="button"
                                onClick={() => { close(); loadCompletedLists(); }}
                                className="w-full px-4 py-2.5 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                              >
                                <History className="w-4 h-4" />
                                Recover completed lists
                              </button>
                              {lists.length > 1 && activeList && (
                                <>
                                  <div className="border-t border-gray-200 dark:border-gray-700 my-1" />
                                  <button
                                    type="button"
                                    onClick={() => { close(); deleteList(activeList.id); }}
                                    className="w-full px-4 py-2.5 flex items-center gap-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    Delete this list
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                          className="w-full"
                        />
                      </div>
                    )}
                    {/* New list — labeled chip beside the selector; the full
                        "New List" option also lives inside the dropdown */}
                    <WidgetChip
                      icon={Plus}
                      label="New"
                      color="primary"
                      onClick={() => setShowNewListModal(true)}
                      title="Create a new shopping list"
                      className="flex-shrink-0"
                      data-tutorial="new-list-button"
                    />
                  </div>
                </div>
                )}

                {/* Active List Header - Ultra Compact Mobile */}
                {activeList && (dashboardProps.showHeader !== false) && (
                  <div className="mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xl flex-shrink-0">📋</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-base sm:text-lg font-bold text-primary-600 dark:text-primary-400 truncate">
                            {activeList.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setNewListName(activeList.name);
                              setNewListStore(activeList.store_name || '');
                              setNewStoreNick(storeNicks[(activeList.store_name || '').toLowerCase()] || '');
                              setEditingListName(true);
                            }}
                            className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-400 hover:text-primary-600 hover:border-primary-300 dark:hover:text-primary-400 dark:hover:border-primary-600 transition-colors flex-shrink-0"
                            title="Rename list"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          {/* Only flag types that change how the list behaves —
                              'general'/'store' are already obvious from the store
                              chip, so they earn no chip. */}
                          {activeList.list_type && !['general', 'store'].includes(activeList.list_type) && (
                            <span
                              className="flex-shrink-0 flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-700"
                              title={`This is a ${activeList.list_type} list`}
                            >
                              {activeList.list_type === 'lab' && <FlaskConical className="w-3 h-3" />}
                              {activeList.list_type === 'lab' ? 'Lab list' : activeList.list_type}
                            </span>
                          )}
                          {/* Store chip — right of the edit chip; opens the
                              store menu (change store / aisles / my stores) */}
                          <div className="relative flex-shrink-0" data-header-menu>
                            <WidgetChip
                              icon={Store}
                              color="blue"
                              onClick={() => setHeaderMenu(headerMenu === 'store' ? null : 'store')}
                              title="Store options"
                              label={activeList.store_name
                                ? (storeNicks[(activeList.store_name || '').toLowerCase()] || activeList.store_name)
                                : 'Set store'}
                              trailing={<ChevronDown className={`w-3.5 h-3.5 transition-transform ${headerMenu === 'store' ? 'rotate-180' : ''}`} />}
                            />
                            <AnimatePresence>
                              {headerMenu === 'store' && (
                                <motion.div
                                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                                  animate={{ opacity: 1, y: 0, scale: 1 }}
                                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                                  transition={{ duration: 0.12 }}
                                  className="absolute left-0 z-50 mt-2 w-52 bg-white dark:bg-gray-800 border-2 border-gray-200 dark:border-gray-700 rounded-lg shadow-xl overflow-hidden"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setHeaderMenu(null);
                                      setNewListName(activeList.name);
                                      setNewListStore(activeList.store_name || '');
                                      setNewStoreNick(storeNicks[(activeList.store_name || '').toLowerCase()] || '');
                                      setEditingListName(true);
                                    }}
                                    className="w-full px-4 py-2.5 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                                  >
                                    <Edit2 className="w-4 h-4" />
                                    {activeList.store_name ? 'Change store' : 'Set store'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => { setHeaderMenu(null); setShowAisleConfig(true); }}
                                    className="w-full px-4 py-2.5 flex items-center gap-2 text-sm text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors"
                                  >
                                    <MapPin className="w-4 h-4" />
                                    Configure aisles
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => { setHeaderMenu(null); setShowStoreManager(true); }}
                                    className="w-full px-4 py-2.5 flex items-center gap-2 text-sm text-green-700 dark:text-green-300 hover:bg-green-50 dark:hover:bg-green-900/20 transition-colors"
                                  >
                                    <Store className="w-4 h-4" />
                                    My Stores
                                  </button>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>
                      </div>
                    </div>
                    {activeList.notes && (
                      <div className="mt-1 text-sm text-gray-500 dark:text-gray-400 italic">
                        {activeList.notes}
                      </div>
                    )}
                  </div>
                )}

                {/* Action row retired — list actions live inside the list
                    dropdown (menuFooter), New List is the + beside it, and
                    Shortcuts/Learn Prices moved into the Add Items header. */}
              </div>
              )}

              {/* Widget zone — everything below the header is a draggable
                  widget; order + zone persist per user (dashboard-main). */}
              <StrictModeDroppable droppableId="dashboard-main" type="widget">
                {(mainProv, mainSnap) => (
                  <div
                    ref={mainProv.innerRef}
                    {...mainProv.droppableProps}
                    className={mainSnap.isDraggingOver ? 'widget-dropzone-active' : ''}
                  >
                    {mainWidgets.map((wid, index) => (
                      <DraggableWidget
                        key={wid}
                        id={wid}
                        index={index}
                        label={WIDGET_LABELS[wid] || wid}
                        hidden={isHidden(wid)}
                        onHide={() => { hide(wid); trackWidget(wid, 'hide'); }}
                        onUnhide={() => unhide(wid)}
                        onMove={(dir) => moveWidget(wid, dir)}
                        moves={movesFor(wid)}
                        locked={widgetLocked(wid)}
                        onToggleLock={() => toggleWidgetLock(wid)}
                      >
                        {renderWidget(wid)}
                      </DraggableWidget>
                    ))}
                    {mainProv.placeholder}
                  </div>
                )}
              </StrictModeDroppable>
            </div>
            </EditableContainer>
          </div>

          {/* Sidebar widget zone — drag any widget between here and the
              main column (dashboard-sidebar). */}
          <StrictModeDroppable droppableId="dashboard-sidebar" type="widget">
            {(sideProv, sideSnap) => (
              <div
                ref={sideProv.innerRef}
                {...sideProv.droppableProps}
                className={`space-y-6 ${sideSnap.isDraggingOver ? 'widget-dropzone-active' : ''}`}
              >
                {sidebarWidgets.map((wid, index) => (
                  <DraggableWidget
                    key={wid}
                    id={wid}
                    index={index}
                    label={WIDGET_LABELS[wid] || wid}
                    hidden={isHidden(wid)}
                    onHide={() => { hide(wid); trackWidget(wid, 'hide'); }}
                    onUnhide={() => unhide(wid)}
                    onMove={(dir) => moveWidget(wid, dir)}
                    moves={movesFor(wid)}
                    locked={widgetLocked(wid)}
                    onToggleLock={() => toggleWidgetLock(wid)}
                  >
                    {renderWidget(wid)}
                  </DraggableWidget>
                ))}
                {sideProv.placeholder}
              </div>
            )}
          </StrictModeDroppable>
              </div>
              </DragDropContext>
            </div>
          </main>

      {/* Widget picker drawer — all registered widgets, zone + visibility */}
      <WidgetDrawer
        open={widgetDrawerOpen}
        onClose={() => setWidgetDrawerOpen(false)}
        mainIds={mainOrder}
        sidebarIds={sidebarOrder}
        isHidden={isHidden}
        hide={hide}
        unhide={unhide}
        isAvailable={isWidgetAvailable}
        moveToZone={moveToZone}
        onResetLayout={resetLayout}
        onLocate={locateWidget}
      />

      {/* Share List Modal */}
      <ShareList
        list={activeList}
        items={items}
        isOpen={showShare}
        onClose={() => setShowShare(false)}
      />

      {/* Floating Notepad */}
      <Notepad
        isOpen={showNotepad}
        onClose={() => setShowNotepad(false)}
        onCloseCompletely={() => { setShowNotepad(false); setNotepadDismissed(true); }}
        launcherEnabled={!notepadDismissed}
        onOpenRequest={() => openNotepad()}
        userId={user?.id}
        onSendToList={async (names) => {
          if (!activeList) { error('No active list selected'); return; }
          try {
            for (const name of names) {
              await shoppingAPI.addItem(activeList.id, { itemName: name, quantity: 1 });
            }
            await loadListItems(activeList.id);
            success(`${names.length} item${names.length === 1 ? '' : 's'} added from notepad`);
          } catch (err) {
            console.error('Error adding notepad items:', err);
            error('Failed to add items from notepad');
          }
        }}
      />

      {/* Item Shortcuts — MDL-powered picker (replaces the old templates modal) */}
      <ItemShortcut
        isOpen={showItemShortcuts}
        onClose={() => setShowItemShortcuts(false)}
        onAddItems={addTemplateItems}
        activeItemNames={(items || []).map((i) => i.item_name)}
      />

      {/* New List Modal */}
      <NewListModal
        isOpen={showNewListModal}
        onClose={() => setShowNewListModal(false)}
        onCreateList={createNewList}
        existingLists={lists}
      />

      {/* Price Learning Modal */}
      <PriceLearningModal
        isOpen={showPriceLearning}
        onClose={() => setShowPriceLearning(false)}
        onSubmit={handlePriceLearningSubmit}
        device={isMobile ? 'mobile' : isTablet ? 'tablet' : 'desktop'}
        isBetaTester={!!(user?.isBetaTester || user?.is_beta_tester)}
        storeLocation={activeList?.store_name ? { name: activeList.store_name } : null}
        onAddToList={activeList ? async (itemData) => {
          try {
            await shoppingAPI.addItem(activeList.id, itemData);
            await loadListItems(activeList.id);
            success('Item added to shopping list!');
          } catch (err) {
            console.error('Error adding item to list:', err);
            error('Failed to add item to list');
          }
        } : null}
      />

        {/* Onboarding Tutorial — mount only once user resolves so the
            localStorage key is stable (avoids onboarding_v3_undefined) */}
        {user && <Onboarding userId={user.id || user.username} />}
        
        {/* Celebration Overlay - quick confetti burst, then off to After Shop */}
        {showCelebration && (
          <Portal><div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none">
            {[...Array(14)].map((_, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 1, x: 0, y: 0, scale: 0 }}
                animate={{
                  opacity: [1, 1, 0],
                  x: Math.cos((i / 14) * Math.PI * 2) * (130 + Math.random() * 140),
                  y: Math.sin((i / 14) * Math.PI * 2) * (110 + Math.random() * 130),
                  scale: [0, 1.2, 0.9],
                  rotate: Math.random() * 360
                }}
                transition={{ duration: 1.5, ease: 'easeOut' }}
                className="absolute text-4xl"
              >
                {['🎉', '✨', '🛒', '🥳', '⭐', '🎊', '✅'][i % 7]}
              </motion.div>
            ))}
            <motion.div
              initial={{ scale: 0, rotate: -8, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 16 }}
              className="text-center bg-white dark:bg-gray-800 rounded-3xl shadow-2xl px-10 py-8"
            >
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: [0, 1.35, 1] }}
                transition={{ delay: 0.15, duration: 0.5 }}
                className="text-7xl mb-3"
              >
                🎉
              </motion.div>
              <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-1">Shopping Complete!</h2>
              <p className="text-lg text-green-600 dark:text-green-400 font-semibold">+{Math.floor((tripSummary?.totalCost ?? totalCost) * 10)} XP</p>

              {/* What's next — the trip pipeline as steps so the user knows
                  exactly where their items are going. */}
              <div className="mt-4 space-y-1.5 text-left">
                {[
                  { icon: '✅', text: `"${tripSummary?.listName || 'List'}" completed`, done: true },
                  { icon: '📦', text: `${tripSummary?.checkedCount ?? checkedCount} items moved to Unpack`, done: true },
                  { icon: '🏠', text: 'Put them away → Home Inventory', done: false },
                ].map((s) => (
                  <motion.div
                    key={s.text}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.4 }}
                    className={`flex items-center gap-2 text-sm font-medium ${s.done ? 'text-gray-700 dark:text-gray-300' : 'text-primary-600 dark:text-primary-400'}`}
                  >
                    <span>{s.icon}</span>
                    <span>{s.text}</span>
                  </motion.div>
                ))}
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-3">Heading to Unpack…</p>
            </motion.div>
          </div></Portal>
        )}
        
        {/* Level Up Modal */}
        {showLevelUp && levelUpData && (
          <LevelUpModal
            isOpen={showLevelUp}
            onClose={() => setShowLevelUp(false)}
            levelData={levelUpData}
          />
        )}
        
        {/* Recovery Modal */}
        {showRecovery && (
          <Portal><div className="fixed inset-0 z-50 flex items-center justify-center bg-black/10 p-4">
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-4xl w-full max-h-[80vh] overflow-hidden">
              <div className="sticky top-0 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-6 py-4 flex items-center justify-between">
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                  🔄 Recover Completed Lists
                </h2>
                <button
                  onClick={() => setShowRecovery(false)}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                >
                  <X className="w-6 h-6 text-gray-500 dark:text-gray-400" />
                </button>
              </div>
              
              <div className="p-6 overflow-y-auto max-h-[calc(80vh-80px)]">
                {completedLists.length === 0 ? (
                  <div className="text-center py-12">
                    <History className="w-16 h-16 mx-auto text-gray-400 mb-4" />
                    <p className="text-gray-600 dark:text-gray-300 text-lg">
                      No completed lists found
                    </p>
                    <p className="text-gray-500 dark:text-gray-400 text-sm mt-2">
                      Completed lists will appear here for recovery
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {completedLists.map((list) => (
                      <div
                        key={list.id}
                        className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 hover:shadow-lg transition-shadow"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex-1">
                            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                              📋 {list.name}
                            </h3>
                            <div className="flex items-center space-x-4 text-sm text-gray-600 dark:text-gray-400">
                              <span>{list.item_count} items</span>
                              <span>${parseFloat(list.total_cost || 0).toFixed(2)}</span>
                              <span>
                                Completed: {new Date(list.completed_at).toLocaleDateString()}
                              </span>
                            </div>
                          </div>
                          <button
                            onClick={() => restoreList(list.id)}
                            className="btn-primary flex items-center"
                          >
                            <History className="w-4 h-4 mr-2" />
                            Restore
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div></Portal>
        )}
        </div>
      </div>

      {/* Toast Notifications */}
      {toasts.map((toast) => (
        <Toast
          key={toast.id}
          message={toast.message}
          type={toast.type}
          onClose={() => hideToast(toast.id)}
          duration={toast.duration}
        />
      ))}

      {/* XP Notifications */}
      <XPNotificationContainer />

      {/* Edit Next Item Modal */}
      {editingNextItem && (
        <CustomEditPanel
          item={editingNextItem}
          isOpen={true}
          onClose={() => setEditingNextItem(null)}
          onSave={async (updatedItem) => {
            try {
              await shoppingAPI.updateItem(activeList.id, editingNextItem.id, updatedItem);
              await loadListItems(activeList.id);
              setEditingNextItem(null);
              success('Item updated!');
            } catch (err) {
              console.error('Error updating item:', err);
              error('Failed to update item');
            }
          }}
        />
      )}

      {/* Add Note Modal */}
      {itemForNote && (
        <Portal><div className="fixed inset-0 z-50 flex items-center justify-center bg-black/10 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-md w-full p-6">
            <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
              <FileText className="w-6 h-6" />
              Add Note: {itemForNote.item_name}
            </h3>
            <RichNoteEditor
              value={noteText}
              onChange={setNoteText}
              placeholder="e.g., Get organic, Check expiration date, etc."
            />
            <div className="flex gap-3 mt-4">
              <button
                onClick={saveNote}
                className="flex-1 btn-primary"
              >
                Save Note
              </button>
              <button
                onClick={() => {
                  setItemForNote(null);
                  setNoteText('');
                }}
                className="flex-1 btn-secondary"
              >
                Cancel
              </button>
            </div>
          </div>
        </div></Portal>
      )}

      {/* Custom Notification */}
      <CustomNotification {...notification} onClose={hideNotification} />

      {/* Edit List Name Modal */}
      {editingListName && (
        <Portal><div className="fixed inset-0 z-50 flex items-center justify-center bg-black/10 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-md w-full p-6">
            <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-4">
              Edit Shopping List
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  List Name
                </label>
                <input
                  type="text"
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  className="input-field"
                  placeholder="Enter list name"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') updateListName();
                    if (e.key === 'Escape') {
                      setEditingListName(false);
                      setNewListName('');
                      setNewListStore('');
                      setNewStoreNick('');
                    }
                  }}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Store Location
                </label>
                <select
                  value={newListStore}
                  onChange={(e) => setNewListStore(e.target.value)}
                  className="input-field"
                >
                  <option value="">No store selected</option>
                  
                  {/* Default store chains */}
                  <optgroup label="Store Chains">
                    <option value="Walmart">Walmart</option>
                    <option value="Target">Target</option>
                    <option value="Kroger">Kroger</option>
                    <option value="Aldi">Aldi</option>
                    <option value="Costco">Costco</option>
                    <option value="Amazon">Amazon Fresh</option>
                    <option value="Whole Foods">Whole Foods Market</option>
                    <option value="Safeway">Safeway</option>
                    <option value="Publix">Publix</option>
                  </optgroup>
                  
                  {/* Custom stores */}
                  {customStores.length > 0 && (
                    <optgroup label="My Custom Stores">
                      {customStores.map((store) => (
                        <option key={store.id} value={store.name}>
                          {store.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {newListStore && (
                  <input
                    type="text"
                    value={newStoreNick}
                    onChange={(e) => setNewStoreNick(e.target.value)}
                    placeholder={`Nickname for ${newListStore} (e.g. "Wally's") — saved for you`}
                    className="input-field mt-2 text-sm"
                  />
                )}
                <button
                  onClick={() => {
                    setEditingListName(false);
                    setShowStoreManager(true);
                  }}
                  className="mt-2 text-sm text-primary-600 dark:text-primary-400 hover:underline flex items-center"
                >
                  🏪 Create custom store or manage aisles →
                </button>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={updateListName}
                disabled={!newListName.trim()}
                className="btn-primary flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Save
              </button>
              <button
                onClick={() => {
                  setEditingListName(false);
                  setNewListName('');
                  setNewListStore('');
                  setNewStoreNick('');
                }}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
            </div>
          </div>
        </div></Portal>
      )}

      {/* Store Manager */}
      <StoreManager
        isOpen={showStoreManager}
        onClose={() => {
          setShowStoreManager(false);
          loadCustomStores(); // Reload stores when manager closes
        }}
        onStoreCreated={(store) => {
          // Optionally set the new store as the active list's store
          console.log('Store created:', store);
          loadCustomStores(); // Reload stores when new store is created
        }}
      />

      {/* Copy/Move Item Modal */}
      <CopyItemModal
        isOpen={showCopyItemModal}
        onClose={() => {
          setShowCopyItemModal(false);
          setItemToCopy(null);
        }}
        item={itemToCopy}
        lists={lists.filter(list => list.id !== activeList?.id)}
        onCopy={copyItemToList}
        onMove={moveItemToList}
      />

      {/* Aisle Configuration Modal */}
      <AisleConfigModal
        isOpen={showAisleConfig}
        onClose={() => setShowAisleConfig(false)}
        storeName={activeList?.store_name}
        userCategories={categories}
        onSave={async (aisles) => {
          console.log('Saving aisles:', aisles);
          setShowAisleConfig(false);
          // Reload items to see aisle updates
          if (activeList) {
            await loadListItems(activeList.id);
          }
        }}
      />

      {/* Save Template Modal */}
      <SaveTemplateModal
        isOpen={showSaveTemplateModal}
        onClose={() => setShowSaveTemplateModal(false)}
        onSave={saveTemplateWithName}
        defaultName={activeList?.name}
      />


      {/* Update Notification - Shows when new version is available */}
      <UpdateNotification />

      {/* Changelog & Feature Tracker */}
      <ChangelogViewer 
        isOpen={showChangelog} 
        onClose={() => setShowChangelog(false)} 
      />

      {/* Calculator Widget */}
      {showCalculator && (
        <CalculatorWidget 
          onClose={() => setShowCalculator(false)}
          device={isMobile ? 'mobile' : 'tablet'}
        />
      )}

      {/* Push notification panel — opened from the floating Apps menu */}
      <NtfyPanel isOpen={showNtfy} onClose={() => setShowNtfy(false)} />

      {/* Floating Buttons Widget */}
      <EditableContainer
        isEditorActive={isEditorActive}
        componentName="Floating Action Buttons"
        onSelect={() => selectWidget('floating-buttons', 'dashboard')}
        isSelected={selectedWidget?.id === 'floating-buttons'}
      >
        <FloatingButtons
          showApps={widgetProperties['floating-buttons']?.showApps !== false}
          showActiveList={widgetProperties['floating-buttons']?.showActiveList !== false}
          showRecipes={widgetProperties['floating-buttons']?.showRecipes !== false}
          position={widgetProperties['floating-buttons']?.position || 'right'}
          buttonSize={widgetProperties['floating-buttons']?.buttonSize || 'medium'}
          spacing={widgetProperties['floating-buttons']?.spacing || 16}
          showAppsMenu={showAppsMenu}
          setShowAppsMenu={setShowAppsMenu}
          setShowCalculator={setShowCalculator}
          setShowNtfy={setShowNtfy}
          showListPanel={showListPanel}
          setShowListPanel={setShowListPanel}
          items={items}
          activeList={activeList}
        />
      </EditableContainer>

      {/* Active Shopping List Tab - Slide-Out Panel */}
      <CustomPanel
        isOpen={showListPanel}
        onClose={() => setShowListPanel(false)}
        shiftSource="list"
        title={`Active Shopping List: ${activeList?.name || 'My List'}`}
        scrollable={true}
        showBackdrop={false}
        actions={[
          {
            label: 'Add Item',
            icon: Plus,
            onClick: () => {
              setShowListPanel(false);
              // Focus on add item input after panel closes
              setTimeout(() => {
                document.querySelector('input[placeholder*="Add"]')?.focus();
              }, 300);
            },
            color: 'bg-green-500 hover:bg-green-600'
          },
          {
            label: 'Shortcuts',
            icon: Zap,
            onClick: () => setShowItemShortcuts(true),
            color: 'bg-indigo-500 hover:bg-indigo-600'
          },
          {
            label: 'Clear Checked',
            icon: Trash2,
            onClick: async () => {
              const checkedItems = items.filter(item => item.is_checked);
              if (checkedItems.length === 0) {
                info('No checked items to clear');
                return;
              }
              for (const item of checkedItems) {
                await deleteItem(item.id);
              }
              success(`Cleared ${checkedItems.length} checked items`);
            },
            color: 'bg-red-500 hover:bg-red-600'
          }
        ]}
      >
        {/* Stats Header */}
        <div className="p-4 bg-gradient-to-r from-blue-50 to-purple-50 dark:from-blue-900/20 dark:to-purple-900/20 border-b border-gray-200 dark:border-gray-700">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                {items.length}
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                Total Items
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                {items.filter(i => i && i.is_checked).length}
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                Found
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">
                ${items.filter(i => i).reduce((sum, item) => sum + (parseFloat(item.price) || 0) * (parseFloat(item.quantity) || 1), 0).toFixed(2)}
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                Total
              </div>
            </div>
          </div>
        </div>

        {/* List Content */}
        <div className="p-4">
          <ItemList
            items={getFilteredItems()}
            onToggleCheck={handleCheckItem}
            onDelete={deleteItem}
            onCopyMove={handleCopyMove}
            triggerAnimation={triggerFlyingAnimation}
            nextItemId={getNextItem()?.id}
            hideCategories={hideCategories}
            onToggleCategories={setListViewMode}
            storeName={activeList?.store_name}
            onLookForThis={handleLookForThis}
            onQuantityChange={handleQuantityChange}
            onPriceUpdate={handlePriceUpdate}
            onAisleChange={handleAisleChange}
            onUnitChange={handleUnitChange}
            onToggleSplurge={handleToggleSplurge}
            onEdit={async (updatedItem) => {
              try {
                const updateData = {
                  item_name: updatedItem.item_name,
                  quantity: updatedItem.quantity,
                  unit: updatedItem.unit,
                  price: updatedItem.price,
                  category: updatedItem.category,
                  item_icon: updatedItem.item_icon,
                  notes: updatedItem.notes
                };
                
                const response = await shoppingAPI.updateItem(activeList.id, updatedItem.id, updateData);
                await loadListItems(activeList.id);
                success('Item updated successfully');
              } catch (err) {
                console.error('Error updating item:', err);
                error('Failed to update item');
              }
            }}
          />
        </div>
      </CustomPanel>

      {/* Custom Notification System */}
      <CustomNotification {...notification} onClose={hideNotification} />
    </PageTransition>
  );
};

export default Dashboard;
