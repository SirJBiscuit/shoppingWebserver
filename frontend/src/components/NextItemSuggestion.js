import React, { useState, useRef } from 'react';
import { MapPin, ArrowRight, Check, SkipForward, EyeOff, Edit2, Undo, X, Plus, Minus, Eye, FileText, AlertCircle, Store, HelpCircle, DollarSign, ArrowLeft, Repeat, Tag, ChevronDown, Trash2, Sparkles, Scale } from 'lucide-react';
import CustomContextMenu from './CustomContextMenu';
import CustomSwipeActions from './CustomSwipeActions';
import WidgetChip from './WidgetChip';
import { motion, AnimatePresence } from 'framer-motion';
import { formatQuantityPlain } from '../utils/formatQuantity';
import { playSound } from '../utils/soundEffects';
import FormattedNote from './FormattedNote';
import CustomNumberPad from './CustomNumberPad';
import { useEditor } from '../contexts/EditorContext';
import { EditableContainer } from './editor/EditorOverlay';
import { Portal, Popup } from '../utils/autoPlacement';
import ItemIcon from './ItemIcon';
import QuickCategoryPicker from './QuickCategoryPicker';
import QuickIconPicker from './QuickIconPicker';
import QuickAislePicker from './QuickAislePicker';
import QuickUnitPicker from './QuickUnitPicker';
import useWidgetSettings from '../widgets/useWidgetSettings';
import WidgetSettingsButton from './widgets/WidgetSettingsButton';

// Info chips — the store/category/price context row rendered as one
// visual family: colored icon tile + tiny label + bold value, with the
// app's 3D press edge. Chips with onClick get a chevron affordance.
const CHIP_TINTS = {
  blue:   'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 border-b-blue-300 dark:border-b-blue-700',
  orange: 'bg-orange-50 dark:bg-orange-900/20 border-orange-200 dark:border-orange-800 border-b-orange-300 dark:border-b-orange-700',
  green:  'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 border-b-green-300 dark:border-b-green-700',
  amber:  'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 border-b-amber-300 dark:border-b-amber-700',
};
const CHIP_ICON_TINTS = {
  blue: 'bg-blue-500', orange: 'bg-orange-500', green: 'bg-green-500', amber: 'bg-amber-500',
};
const CHIP_TEXT = {
  blue: 'text-blue-700 dark:text-blue-300', orange: 'text-orange-700 dark:text-orange-300',
  green: 'text-green-700 dark:text-green-300', amber: 'text-amber-700 dark:text-amber-300',
};

const InfoChip = ({ icon: Icon, label, value, tint, onClick, title }) => {
  const El = onClick ? motion.button : motion.div;
  return (
    <El
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={title}
      whileTap={onClick ? { scale: 0.94, y: 2 } : undefined}
      className={`flex items-center gap-2.5 rounded-2xl border-2 border-b-4 ${onClick ? 'active:border-b-2 cursor-pointer' : ''} ${CHIP_TINTS[tint]} px-3 py-1.5 shadow-sm`}
    >
      <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-white ${CHIP_ICON_TINTS[tint]}`}>
        <Icon className="w-4 h-4" />
      </span>
      <span className="flex flex-col items-start leading-tight min-w-0">
        <span className={`text-[9px] font-bold uppercase tracking-wider ${CHIP_TEXT[tint]} opacity-80`}>{label}</span>
        <span className="text-sm font-bold text-gray-900 dark:text-white truncate max-w-[150px]">{value}</span>
      </span>
      {onClick && <ChevronDown className={`w-3.5 h-3.5 ${CHIP_TEXT[tint]} opacity-70 shrink-0`} />}
    </El>
  );
};

const NextItemSuggestion = (props) => {
  const { isEditorActive, selectWidget, selectedWidget, widgetProperties } = useEditor();
  const aveProps = widgetProperties['next-item-suggestion'] || {};
  
  return (
    <EditableContainer
      isEditorActive={isEditorActive}
      componentName="Next Item Suggestion"
      onSelect={() => selectWidget('next-item-suggestion', 'dashboard')}
      isSelected={selectedWidget?.id === 'next-item-suggestion'}
    >
      <NextItemSuggestionContent {...props} {...aveProps} />
    </EditableContainer>
  );
};

const NextItemSuggestionContent = ({
  nextItem: incomingItem,
  sameAisleItems = [],
  onCheck, 
  onCycle,
  onSkip,
  onHide, 
  onCopyMove, 
  onJumpToItem, 
  onEdit, 
  onUndo, 
  onBack, 
  onDeferItem, 
  onQuantityChange,
  onUnitChange,
  onToggleSplurge,
  peekNextItem,
  storeName, 
  onAddNote, 
  onRemoveNote, 
  onMarkUnavailable, 
  onChangeStore, 
  triggerCheckmarkAnimation, 
  onPriceUpdate, 
  triggerFlyingAnimation,
  onCategoryChange,
  onIconChange,
  tripTotal = 0,
  listTotal = 0,
  progressChecked = 0,
  progressTotal = 0,
  // AVE Properties
  showAisle = true,
  showCategory = true,
  showPrice = true,
  showQuantity = true,
  showNotes = true,
  showSameAisleItems = true,
  showPeekNext = true,
  highlightColor = '#6366f1',
  compactMode = false,
  autoAdvance = true,
  showQuickActions = true
}) => {
  const [showGuide, setShowGuide] = useState(() => {
    return !localStorage.getItem('lookingForNextGuideShown');
  });
  const [showGuideOptOut, setShowGuideOptOut] = useState(false); // "don't show again?" popup
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [catAnchor, setCatAnchor] = useState(null); // {cx, top, bottom} for anchored picker

  // Guide UX: it auto-dismisses after ~5s (view-only — NOT persisted), then
  // a delayed animated popup offers the permanent opt-out. Only clicking
  // "Don't show again" writes the localStorage flag.
  React.useEffect(() => {
    if (!showGuide) return undefined;
    const hideT = setTimeout(() => setShowGuide(false), 5000);
    const askT = setTimeout(() => {
      if (!localStorage.getItem('lookingForNextGuideShown')) setShowGuideOptOut(true);
    }, 8000);
    return () => { clearTimeout(hideT); clearTimeout(askT); };
  }, [showGuide]);
  const [helpPos, setHelpPos] = useState(null);    // help tooltip anchor {x,y}
  const [ctxMenu, setCtxMenu] = useState(null);    // right-click menu {x,y}
  const [iconPick, setIconPick] = useState(null);  // {cx, top, bottom} anchor for QuickIconPicker
  const [aislePick, setAislePick] = useState(null); // {cx, top, bottom} anchor for QuickAislePicker
  const [unitPick, setUnitPick] = useState(null); // anchor for QuickUnitPicker
  const [heldItem, setHeldItem] = useState(null); // found item held until Cycle releases it
  // Mark-found is sticky: checking an item freezes the card on it (Found!
  // state stays toggled) until the user cycles — then it releases to the
  // real next item rather than skipping past it.
  const nextItem = heldItem || incomingItem;
  const [isChecked, setIsChecked] = useState(nextItem?.is_checked || false);
  const [quickPrice, setQuickPrice] = useState(nextItem?.price ? nextItem.price.toString() : '');
  const [showPriceInput, setShowPriceInput] = useState(false);
  const [priceSetTime, setPriceSetTime] = useState(null);
  const [predictedAisle, setPredictedAisle] = useState(null);
  const [aisleConfidence, setAisleConfidence] = useState(null);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [swipeX, setSwipeX] = useState(0); // live drag offset for swipe feedback
  const [priceControlsOpen, setPriceControlsOpen] = useState(false); // peek when autoHide on

  // Quick Price widget — standard widget settings (enable/size/auto-hide)
  const { values: wSettings, setSetting: setWSetting } = useWidgetSettings('looking-for-next');
  const priceEnabled = wSettings.priceWidgetEnabled !== false;
  const priceSize = wSettings.priceWidgetSize || 'default';
  const priceAutoHide = !!wSettings.priceControlsAutoHide;
  // Resizable density map — compact trims paddings/fonts, large enlarges
  const PZ = {
    compact: { box: 'p-2', price: 'text-2xl', chip: 'py-1 text-[10px]', head: 'text-xs' },
    default: { box: 'p-3', price: 'text-3xl', chip: 'py-1.5 text-xs', head: 'text-sm' },
    large:   { box: 'p-4', price: 'text-4xl', chip: 'py-2 text-sm', head: 'text-base' },
  }[priceSize] || { box: 'p-3', price: 'text-3xl', chip: 'py-1.5 text-xs', head: 'text-sm' };
  const [deviceType, setDeviceType] = useState('tablet'); // Default to tablet for safety
  const checkboxRef = useRef(null);
  const priceTrackingTimerRef = useRef(null);
  const sameAisleIconRefs = useRef({});
  const grabTheseScrollRef = useRef(null);
  const priceInputRef = useRef(null);

  // Detect device type
  React.useEffect(() => {
    const detectDevice = () => {
      const width = window.innerWidth;
      const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

      // Device detection based on screen width AND touch capability
      // Mobile: < 500px with touch
      // Tablet: 500-1023px with touch
      // Desktop: >= 1024px (regardless of touch)

      if (width < 500 && isTouchDevice) {
        setDeviceType('mobile');
      }
      else if (width >= 500 && width < 1024 && isTouchDevice) {
        setDeviceType('tablet');
      }
      else {
        setDeviceType('desktop');
      }
    };
    
    detectDevice();
    window.addEventListener('resize', detectDevice);
    return () => window.removeEventListener('resize', detectDevice);
  }, []);

  // Safety: release the held item if the real suggestion moved to a
  // different list (e.g. user switched lists while an item was held).
  React.useEffect(() => {
    if (heldItem && incomingItem && heldItem.shopping_list_id !== incomingItem.shopping_list_id) {
      setHeldItem(null);
    }
  }, [heldItem, incomingItem]);

  // Update local state when nextItem changes
  React.useEffect(() => {
    setIsChecked(nextItem?.is_checked || false);
    setQuickPrice(nextItem?.price ? nextItem.price.toString() : '');
    setShowPriceInput(false);
    setPriceSetTime(null);
    // Clear any pending price tracking timer
    if (priceTrackingTimerRef.current) {
      clearTimeout(priceTrackingTimerRef.current);
      priceTrackingTimerRef.current = null;
    }
  }, [nextItem?.id, nextItem?.is_checked]);

  // Auto-scroll Grab These Too section when items are checked
  React.useEffect(() => {
    if (!grabTheseScrollRef.current || sameAisleItems.length === 0) return;

    const scrollContainer = grabTheseScrollRef.current;
    const checkedItems = sameAisleItems.filter(item => item.is_checked);
    const uncheckedItems = sameAisleItems.filter(item => !item.is_checked);

    // If there are unchecked items, scroll to show the first unchecked item
    if (uncheckedItems.length > 0 && checkedItems.length > 0) {
      const firstUncheckedIndex = sameAisleItems.findIndex(item => !item.is_checked);
      
      // Add auto-scrolling class for animation
      scrollContainer.classList.add('auto-scrolling');
      
      // Smooth scroll to the first unchecked item
      setTimeout(() => {
        const itemHeight = 80; // Approximate height of each item
        const scrollPosition = firstUncheckedIndex * itemHeight;
        
        scrollContainer.scrollTo({
          top: scrollPosition,
          behavior: 'smooth'
        });
        
        // Remove auto-scrolling class after animation
        setTimeout(() => {
          scrollContainer.classList.remove('auto-scrolling');
        }, 1500);
      }, 100);
    }
  }, [sameAisleItems]);

  // Auto-save price to database after user keeps it for 3 seconds
  React.useEffect(() => {
    if (priceSetTime && quickPrice && parseFloat(quickPrice) > 0) {
      // Clear any existing timer
      if (priceTrackingTimerRef.current) {
        clearTimeout(priceTrackingTimerRef.current);
      }
      
      // Set new timer for 3 seconds
      priceTrackingTimerRef.current = setTimeout(() => {
        // Save price to database
        if (onPriceUpdate) {
          console.log(`Auto-saving price $${quickPrice} for ${nextItem.item_name} after 3 seconds`);
          onPriceUpdate(nextItem.id, parseFloat(quickPrice), true); // true = auto-save
        }
      }, 3000);
    }
    
    return () => {
      if (priceTrackingTimerRef.current) {
        clearTimeout(priceTrackingTimerRef.current);
      }
    };
  }, [priceSetTime, quickPrice, nextItem?.id, nextItem?.item_name, onPriceUpdate]);

  // Fetch predicted aisle from MDL system
  React.useEffect(() => {
    const fetchPredictedAisle = async () => {
      // Only fetch if we don't have a confirmed aisle and we have a store
      if (!nextItem || nextItem.aisle || !storeName) {
        setPredictedAisle(null);
        setAisleConfidence(null);
        return;
      }

      try {
        const token = localStorage.getItem('token');
        // For now, we'll use storeName as a simple identifier
        // Later this will use actual store_id from store_locations table
        const storeId = encodeURIComponent(storeName);
        const itemName = encodeURIComponent(nextItem.item_name);
        
        const response = await fetch(`/api/mdl/aisle/${itemName}/${storeId}`, {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });

        if (response.ok) {
          const data = await response.json();
          if (data.aisle) {
            setPredictedAisle(data.aisle);
            setAisleConfidence(data.confidence);
          } else {
            setPredictedAisle(null);
            setAisleConfidence(null);
          }
        } else {
          // API not ready yet or no prediction available
          setPredictedAisle(null);
          setAisleConfidence(null);
        }
      } catch (error) {
        // Silently fail - MDL system might not be fully deployed yet
        console.log('MDL aisle prediction not available yet');
        setPredictedAisle(null);
        setAisleConfidence(null);
      }
    };

    fetchPredictedAisle();
  }, [nextItem?.id, nextItem?.item_name, nextItem?.aisle, storeName]);

  const hideGuide = () => {
    // Session dismiss only — permanent opt-out is an explicit choice
    // via the popup, not a side-effect of closing the banner once.
    setShowGuide(false);
  };

  const neverShowGuide = () => {
    localStorage.setItem('lookingForNextGuideShown', 'true');
    setShowGuide(false);
    setShowGuideOptOut(false);
  };

  // Report aisle location to MDL system — accepts the configured aisle
  // chips' string numbers ("A1") as well as plain ints.
  const reportAisle = async (aisleNumber, aisleName) => {
    try {
      const token = localStorage.getItem('token');
      const storeId = encodeURIComponent(storeName || 'unknown');
      const clearing = aisleNumber == null;
      const raw = clearing ? '' : String(aisleNumber).trim();
      const aisleNum = /^\d+$/.test(raw) ? parseInt(raw, 10) : (clearing ? null : raw);
      
      // Report to MDL system for learning — skipped when clearing
      const mdlResponse = clearing ? { ok: true } : await fetch('/api/mdl/aisle/report', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          itemName: nextItem.item_name,
          aisleNumber: aisleNum,
          storeId: storeId,
          wasCorrect: predictedAisle ? (String(aisleNum) === String(predictedAisle)) : null,
          categoryId: nextItem.category
        })
      });
      
      if (!mdlResponse.ok) {
        console.warn('MDL aisle report failed, but continuing with item update');
      }
      
      // Update the item's aisle field in the database
      const response = await fetch(`/api/shopping/lists/${nextItem.shopping_list_id}/items/${nextItem.id}`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          aisle_number: aisleNum,
          ...(aisleName ? { aisle_name: aisleName } : {})
        })
      });
      
      if (response.ok) {
        // Update local state
        nextItem.aisle = aisleNum;
        if (aisleName) nextItem.aisle_name = aisleName;
        
        // Show success message with feedback
        playSound('success');
        
        // Show different messages based on prediction accuracy
        if (predictedAisle && String(aisleNum) === String(predictedAisle)) {
          // User confirmed our prediction
          console.log(`✅ Prediction confirmed! Aisle ${aisleNum} was correct`);
        } else if (predictedAisle) {
          // User corrected our prediction
          console.log(`📍 Aisle updated from ${predictedAisle} to ${aisleNum}`);
        } else {
          // First time reporting this item
          console.log(`📍 Aisle ${aisleNum} saved for ${nextItem.item_name}`);
        }
        
        // Update displayed aisle
        setPredictedAisle(null); // Clear prediction since we now have confirmed aisle
        setAisleConfidence(null);
      } else {
        console.error('Failed to update item aisle');
      }
    } catch (error) {
      console.error('Error reporting aisle:', error);
    }
  };

  // Get price color based on comparison (future: compare with historical prices)
  const getPriceColor = (price, avgPrice) => {
    if (!price || !avgPrice) return 'text-gray-600 dark:text-gray-400';
    const ratio = price / avgPrice;
    if (ratio <= 0.8) return 'text-green-600 dark:text-green-400'; // Great price!
    if (ratio <= 0.95) return 'text-yellow-600 dark:text-yellow-400'; // Good price
    if (ratio <= 1.1) return 'text-orange-500 dark:text-orange-400'; // Fair price
    return 'text-red-600 dark:text-red-400'; // High price
  };

  // Get price badge background
  const getPriceBadgeColor = (price, avgPrice) => {
    if (!price || !avgPrice) return 'bg-gray-100 dark:bg-gray-700';
    const ratio = price / avgPrice;
    if (ratio <= 0.8) return 'bg-green-100 dark:bg-green-900/30 border-green-300 dark:border-green-700';
    if (ratio <= 0.95) return 'bg-yellow-100 dark:bg-yellow-900/30 border-yellow-300 dark:border-yellow-700';
    if (ratio <= 1.1) return 'bg-orange-100 dark:bg-orange-900/30 border-orange-300 dark:border-orange-700';
    return 'bg-red-100 dark:bg-red-900/30 border-red-300 dark:border-red-700';
  };

  // Show "No items left" message when all items are checked
  if (!nextItem) {
    return (
      <motion.div
        data-looking-for-next
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-6 w-full max-w-full bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 border-2 border-blue-300 dark:border-blue-700 rounded-xl shadow-lg relative overflow-hidden"
      >
        <div className="p-6 text-center">
          <div className="flex flex-col items-center gap-3">
            <div className="bg-blue-500 text-white rounded-full p-4">
              <Check className="w-8 h-8" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-blue-900 dark:text-blue-100 mb-1">
                All Done! 🎉
              </h3>
              <p className="text-sm text-blue-700 dark:text-blue-300">
                No items left to find. Great job shopping!
              </p>
            </div>
            {peekNextItem && (
              <button
                onClick={() => onUndo()}
                className="mt-2 px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-lg flex items-center gap-2 transition-colors"
              >
                <Undo className="w-4 h-4" />
                Undo Last Check
              </button>
            )}
          </div>
        </div>
      </motion.div>
    );
  }

  // Aisle total — still-to-grab spend in this aisle (checked items are
  // already in the "In cart" total, so they're excluded here) + the main
  // item when it's still unchecked.
  const aisleTotal = sameAisleItems.reduce(
    (sum, i) => sum + (i?.is_checked ? 0 : (parseFloat(i?.price) || 0) * (parseFloat(i?.quantity) || 1)), 0
  ) + (nextItem.is_checked ? 0 : (parseFloat(nextItem.price) || 0) * (parseFloat(nextItem.quantity) || 1));

  // Shared "more actions" list - radial menu on desktop/tablet, sheet on mobile
  const moreActions = [
    onSkip && { icon: SkipForward, label: 'Skip', onClick: () => onSkip(nextItem), color: 'bg-gradient-to-br from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800', show: true },
    onEdit && { icon: Edit2, label: 'Edit', onClick: () => onEdit(nextItem), color: 'bg-gradient-to-br from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700', show: true },
    onJumpToItem && { icon: ArrowRight, label: 'Go To', onClick: () => onJumpToItem(nextItem), color: 'bg-gradient-to-br from-purple-500 to-purple-600 hover:from-purple-600 hover:to-purple-700', show: true },
    { icon: ArrowLeft, label: 'Back', onClick: onBack, color: onBack ? 'bg-gradient-to-br from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800' : 'bg-gradient-to-br from-gray-400 to-gray-500', show: true },
    onToggleSplurge && { icon: Sparkles, label: nextItem.is_splurge ? 'Un-splurge' : 'Splurge', onClick: () => onToggleSplurge(nextItem), color: nextItem.is_splurge ? 'bg-gradient-to-br from-rose-600 to-rose-700 hover:from-rose-700 hover:to-rose-800' : 'bg-gradient-to-br from-rose-400 to-pink-500 hover:from-rose-500 hover:to-pink-600', show: true },
    onUndo && { icon: Undo, label: 'Undo', onClick: onUndo, color: onUndo ? 'bg-gradient-to-br from-gray-600 to-gray-700 hover:from-gray-700 hover:to-gray-800' : 'bg-gradient-to-br from-gray-400 to-gray-500', show: true },
    onDeferItem && { icon: X, label: 'Remove', onClick: () => onDeferItem(nextItem), color: 'bg-gradient-to-br from-red-500 to-red-600 hover:from-red-600 hover:to-red-700', show: true },
    onAddNote && { icon: FileText, label: 'Note', onClick: () => onAddNote(nextItem), color: 'bg-gradient-to-br from-teal-500 to-teal-600 hover:from-teal-600 hover:to-teal-700', show: true },
    onMarkUnavailable && { icon: AlertCircle, label: 'N/A', onClick: () => onMarkUnavailable(nextItem), color: 'bg-gradient-to-br from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800', show: true },
    onChangeStore && { icon: Store, label: 'Store', onClick: () => onChangeStore(nextItem), color: 'bg-gradient-to-br from-indigo-500 to-indigo-600 hover:from-indigo-600 hover:to-indigo-700', show: true }
  ].filter(Boolean);

  // Quick price adjusters - set + persist immediately
  const savePriceValue = async (value) => {
    const formatted = Math.max(0, value).toFixed(2);
    setQuickPrice(formatted);
    if (onPriceUpdate) await onPriceUpdate(nextItem.id, parseFloat(formatted));
  };

  const adjustPrice = async (delta) => {
    const base = parseFloat(quickPrice || nextItem.price || 0) || 0;
    await savePriceValue(base + delta);
  };

  // Mark-found — shared by the big button and the right-swipe gesture.
  // While held, pressing again un-finds the item (parent toggles it back).
  const handleMarkFound = async () => {
    if (isChecked) {
      setIsChecked(false);
      setHeldItem(null);
      if (onCheck) onCheck(nextItem);
      return;
    }
    setIsChecked(true);
    playSound('check');
    const priceValue = parseFloat(quickPrice);
    if (!isNaN(priceValue) && priceValue >= 0 && onPriceUpdate) {
      await onPriceUpdate(nextItem.id, priceValue);
    }

    // Trigger checkmark animation from this button to the item's checkbox
    if (triggerCheckmarkAnimation && checkboxRef.current && nextItem) {
      const targetCheckbox = document.querySelector(`[data-item-checkbox="${nextItem.id}"]`);
      if (targetCheckbox) {
        triggerCheckmarkAnimation(nextItem, checkboxRef.current, targetCheckbox);
      }
    }

    if (onCheck) onCheck(nextItem);
    setHeldItem(nextItem); // stay on this item until the user cycles
  };

  return (
    <>
    <motion.div
      data-looking-for-next
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`mb-6 w-full max-w-full border-2 rounded-xl shadow-lg relative overflow-hidden transition-all duration-300 ${
        nextItem.is_splurge
          ? 'bg-gradient-to-r from-rose-50 to-pink-50 dark:from-rose-900/20 dark:to-pink-900/20 border-rose-300 dark:border-rose-700'
          : 'bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border-green-300 dark:border-green-700'
      }`}
    >
      {/* Visual Guide Banner */}
      {showGuide && (
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-gradient-to-r from-blue-600 to-blue-500 text-white px-4 py-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-3xl">👋</span>
              <div>
                <p className="font-bold text-sm">Looking for Next helps you shop faster!</p>
                <p className="text-xs text-blue-100 mt-0.5">✓ Check off • 🔁 Cycle to next • ✏️ Edit • 🔢 Adjust quantity</p>
              </div>
            </div>
            <button onClick={hideGuide} className="hover:bg-blue-700 rounded-lg p-2 transition-colors flex-shrink-0">
              <X className="w-4 h-4" />
            </button>
          </div>
        </motion.div>
      )}

      {/* Delayed opt-in popup — asks before persisting the dismissal */}
      <Portal>
        <AnimatePresence>
          {showGuideOptOut && (
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 300, damping: 22 }}
              className="fixed bottom-24 right-4 z-[9999] w-72 bg-slate-900 border border-blue-500/40 rounded-xl shadow-2xl p-4"
            >
              <p className="text-sm font-semibold text-white">Seen this before?</p>
              <p className="text-xs text-slate-300 mt-1">
                Hide this guide permanently — you can reopen the button guide anytime with the ? button.
              </p>
              <div className="flex gap-2 mt-3">
                <button
                  onClick={neverShowGuide}
                  className="flex-1 text-xs font-semibold py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition"
                >
                  Don't show again
                </button>
                <button
                  onClick={() => setShowGuideOptOut(false)}
                  className="flex-1 text-xs py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                >
                  Keep showing
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Portal>

      {/* Main Content */}
      <div className="p-4">
        {/* Header Row */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="bg-green-500 text-white rounded-full p-1.5">
              <ArrowRight className="w-4 h-4" />
            </div>
            <span className="text-xs font-bold text-green-700 dark:text-green-300 uppercase tracking-wide">
              Looking for Next
            </span>
            {progressTotal > 0 && (() => {
              const pct = Math.min(1, progressChecked / progressTotal);
              const R = 8; const C = 2 * Math.PI * R;
              return (
                <span className="relative inline-flex items-center justify-center"
                  title={`${progressChecked} of ${progressTotal} checked off`}>
                  <svg width="26" height="26" viewBox="0 0 26 26" className="-rotate-90">
                    <title>{`${progressChecked} of ${progressTotal} items checked off`}</title>
                    <circle cx="13" cy="13" r={R} fill="none" strokeWidth="3.5"
                      className="stroke-green-200 dark:stroke-green-800" />
                    <circle cx="13" cy="13" r={R} fill="none" strokeWidth="3.5"
                      strokeLinecap="round"
                      className="stroke-green-500"
                      strokeDasharray={C}
                      strokeDashoffset={C * (1 - pct)}
                      style={{ transition: 'stroke-dashoffset 0.5s ease' }} />
                  </svg>
                  <span className="absolute text-[8px] font-bold text-green-700 dark:text-green-300">
                    {Math.round(pct * 100)}%
                  </span>
                </span>
              );
            })()}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={(e) => {
                if (helpPos) { setHelpPos(null); return; }
                const r = e.currentTarget.getBoundingClientRect();
                setHelpPos({ x: r.left, y: r.bottom + 8 });
              }}
              className={`p-3 rounded-lg transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center ${
                helpPos
                  ? 'bg-blue-500 text-white'
                  : 'hover:bg-green-200 dark:hover:bg-green-800'
              }`}
              aria-label="Show help guide"
              title="Button guide"
            >
              <HelpCircle className={`w-5 h-5 ${helpPos ? 'text-white' : 'text-green-700 dark:text-green-300'}`} />
            </button>
            <button
              onClick={onHide}
              className="p-3 hover:bg-green-200 dark:hover:bg-green-800 rounded-lg transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
              aria-label="Hide Looking for Next"
            >
              <EyeOff className="w-5 h-5 text-green-700 dark:text-green-300" />
            </button>
          </div>
        </div>

        {/* Running totals — cart so far, this aisle, whole list */}
        {(tripTotal > 0 || aisleTotal > 0 || listTotal > 0) && (
          <div className="flex items-center gap-3 mb-3 text-[11px] font-semibold flex-wrap">
            {tripTotal > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                <Check className="w-3 h-3" />
                In cart ${tripTotal.toFixed(2)}
              </span>
            )}
            {aisleTotal > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-700">
                <MapPin className="w-3 h-3" />
                Aisle ${aisleTotal.toFixed(2)}
              </span>
            )}
            {listTotal > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-gray-600">
                <DollarSign className="w-3 h-3" />
                List ${listTotal.toFixed(2)}
              </span>
            )}
          </div>
        )}

        {/* Button Guide — tooltip popup anchored to the ? button */}
        <Portal><AnimatePresence>
          {helpPos && (
            <>
              <div className="fixed inset-0 z-[100]" onClick={() => setHelpPos(null)} />
              <Popup x={helpPos.x} y={helpPos.y} width={300}
                className="z-[101] w-[300px] bg-blue-50 dark:bg-blue-900/30 border-2 border-blue-300 dark:border-blue-700 rounded-xl shadow-2xl p-4"
                sheetClassName="bg-blue-50 dark:bg-blue-900/30 border-t-2 border-blue-300 dark:border-blue-700 p-4"
              >
                <h4 className="font-bold text-blue-900 dark:text-blue-100 mb-3 flex items-center gap-2">
                  <HelpCircle className="w-5 h-5" />
                  Button Guide
                </h4>
                <div className="space-y-2 text-sm">
                  <div className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-green-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">Checkbox:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Mark item as found in store</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Edit2 className="w-4 h-4 text-blue-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">Edit:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Change item details (name, quantity, price, etc.)</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Eye className="w-4 h-4 text-purple-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">Go To:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Scroll to this item in your full list</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <SkipForward className="w-4 h-4 text-yellow-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">Skip:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Skip for now, come back to it later</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <X className="w-4 h-4 text-red-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">Remove Item:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Permanently delete item from list</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Undo className="w-4 h-4 text-gray-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">Undo:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Go back to previous item you skipped</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <FileText className="w-4 h-4 text-teal-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">Add Note:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Quick reminder (e.g., "Get organic")</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-orange-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">Unavailable:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Item is out of stock at this store</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Store className="w-4 h-4 text-indigo-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">Change Store:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Move item to a different store list</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="flex gap-1 mt-0.5">
                      <Minus className="w-4 h-4 text-gray-600 flex-shrink-0" />
                      <Plus className="w-4 h-4 text-gray-600 flex-shrink-0" />
                    </div>
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">+/- Buttons:</span>
                      <span className="text-gray-700 dark:text-gray-300"> Quickly adjust quantity needed</span>
                    </div>
                  </div>
                </div>
              </Popup>
            </>
          )}
        </AnimatePresence></Portal>

        {/* Item Info Row - Mobile Responsive (right-click opens actions).
            Swipe right = mark found, swipe left = cycle to the next item —
            directional tint bands appear while dragging past ~30px. */}
        <motion.div
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.3}
          onDrag={(e, info) => setSwipeX(info.offset.x)}
          onDragEnd={(e, info) => {
            setSwipeX(0);
            if (info.offset.x > 90) handleMarkFound();
            else if (info.offset.x < -90) {
              // release the found item (resync check state), don't skip ahead
              if (heldItem) { setHeldItem(null); setIsChecked(incomingItem?.is_checked || false); }
              else onCycle?.();
            }
          }}
          className="relative flex items-start gap-3 sm:gap-4 mb-3 touch-pan-y rounded-xl"
          onContextMenu={(e) => {
            if (!moreActions.length) return;
            e.preventDefault();
            setCtxMenu({ x: e.clientX, y: e.clientY });
          }}
        >
          {swipeX > 30 && (
            <div className="absolute inset-0 rounded-xl bg-green-500/20 border-2 border-green-500/60 flex items-center pl-3 pointer-events-none z-10">
              <Check className="w-6 h-6 text-green-600" strokeWidth={3} />
              <span className="ml-1 text-xs font-bold text-green-700 dark:text-green-300">Found</span>
            </div>
          )}
          {swipeX < -30 && (
            <div className="absolute inset-0 rounded-xl bg-blue-500/20 border-2 border-blue-500/60 flex items-center justify-end pr-3 pointer-events-none z-10">
              <span className="mr-1 text-xs font-bold text-blue-700 dark:text-blue-300">Next</span>
              <Repeat className="w-6 h-6 text-blue-600" strokeWidth={3} />
            </div>
          )}
          {/* Large Icon — tap to quick-swap via the icon picker */}
          <button
            type="button"
            onClick={(e) => {
              if (!onIconChange) return;
              const r = e.currentTarget.getBoundingClientRect();
              setIconPick({ cx: r.left + r.width / 2, top: r.top, bottom: r.bottom });
            }}
            className={`text-5xl sm:text-6xl flex-shrink-0 leading-none ${onIconChange ? 'tap-target rounded-xl' : ''}`}
            title={onIconChange ? 'Change item icon' : undefined}
          >
            <ItemIcon icon={nextItem.item_icon} emojiClass="text-5xl sm:text-6xl" imgClass="w-14 h-14 sm:w-16 sm:h-16 rounded-xl object-cover ring-2 ring-green-300 dark:ring-green-700 shadow-md" />
          </button>
          
          <div className="flex-1 min-w-0">
            {/* Item Name */}
            <h3 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white leading-tight mb-2">
              {nextItem.item_name}
            </h3>

            {/* Control deck — quantity stepper, Mark Found, aisle picker.
                Wraps on mobile: stepper + aisle share a row, Mark Found
                takes a full-width thumb row below. */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Quantity — tactile stepper: colored -/+ tiles, big
                  readout with the unit labeled underneath */}
              {showQuantity !== false && (
                <div className="flex items-center gap-1 bg-white dark:bg-gray-800 rounded-2xl border-2 border-b-4 border-gray-200 dark:border-gray-600 border-b-gray-300 dark:border-b-gray-500 px-1.5 py-1.5 shadow-md self-start">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.82 }}
                    onClick={() => onQuantityChange?.(nextItem, -1)}
                    className="w-11 h-11 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/60 hover:bg-red-200 dark:hover:bg-red-900/50 transition-colors"
                    title="One less"
                  >
                    <Minus className="w-5 h-5" strokeWidth={2.75} />
                  </motion.button>
                  <div className="min-w-[64px] sm:min-w-[80px] text-center px-1">
                    <span className="block text-xl font-bold text-gray-900 dark:text-white leading-none">
                      {formatQuantityPlain(nextItem.quantity || 1)}
                    </span>
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-gray-400 mt-0.5">
                      {nextItem.unit || 'qty'}
                    </span>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.82 }}
                    onClick={() => onQuantityChange?.(nextItem, 1)}
                    className="w-11 h-11 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400 border border-green-200 dark:border-green-800/60 hover:bg-green-200 dark:hover:bg-green-900/50 transition-colors"
                    title="One more"
                  >
                    <Plus className="w-5 h-5" strokeWidth={2.75} />
                  </motion.button>
                </div>
              )}

              {/* Mark Found — the primary action, rendered as a full
                  green 3D button with the spring-check tile inside */}
              <motion.button
                ref={checkboxRef}
                onClick={handleMarkFound}
                className={`flex items-center justify-center sm:justify-start gap-2.5 w-full sm:w-auto sm:self-start order-last rounded-2xl border-2 border-b-4 active:border-b-2 px-4 py-2 min-h-[52px] shadow-md select-none transition-colors ${
                  isChecked
                    ? 'bg-green-600 border-green-500 border-b-green-800'
                    : 'bg-gradient-to-br from-green-500 to-emerald-600 border-green-400/70 border-b-emerald-800 hover:from-green-400 hover:to-emerald-500'
                }`}
                whileTap={{ scale: 0.95, y: 2 }}
                title={isChecked ? 'Found!' : 'Mark item as found'}
              >
                <motion.span
                  animate={isChecked
                    ? { scale: [1, 1.25, 0.95, 1.05, 1], rotate: [0, -10, 10, -5, 0] }
                    : { scale: 1 }}
                  transition={{ duration: 0.45, ease: 'easeOut' }}
                  className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                    isChecked
                      ? 'bg-white border-white'
                      : 'bg-white/15 border-white/50'
                  }`}
                >
                  {isChecked && (
                    <motion.span
                      initial={{ scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 15 }}
                    >
                      <Check className="w-5 h-5 text-green-600" strokeWidth={4} />
                    </motion.span>
                  )}
                </motion.span>
                <span className="font-bold text-sm sm:text-base text-white">
                  {isChecked ? 'Found!' : 'Mark Found'}
                </span>
              </motion.button>

              {/* Aisle chip — state-aware: shows the confirmed aisle,
                  the MDL guess, or the plain report action. Opens the
                  quick picker (configured aisles + prediction + custom). */}
              {storeName && (
                <WidgetChip
                  icon={MapPin}
                  label={nextItem.aisle
                    ? `Aisle ${nextItem.aisle}`
                    : predictedAisle
                      ? `Guess: ${predictedAisle}`
                      : 'Aisle'}
                  color={nextItem.aisle ? 'blue' : predictedAisle ? 'yellow' : 'purple'}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setAislePick({ cx: r.left + r.width / 2, top: r.top, bottom: r.bottom });
                  }}
                  title="Report which aisle you found this in"
                  className="!px-4 !py-2.5 !text-sm sm:!text-base min-h-[44px]"
                />
              )}
            </div>
            
            {/* Context chips — store / category / price / aisle, one
                visual family. Clickable chips carry a chevron. */}
            <div className="flex items-center gap-2 flex-wrap mt-2">
              {storeName && (
                <InfoChip icon={Store} label="Shopping at" value={storeName} tint="blue" />
              )}
              {showCategory && (nextItem.category_name || nextItem.category) && (
                <InfoChip
                  icon={Tag}
                  label="Category"
                  value={nextItem.category_name || nextItem.category}
                  tint="orange"
                  title="Change category"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setCatAnchor({ cx: r.left + r.width / 2, top: r.top, bottom: r.bottom });
                    setShowCategoryPicker(true);
                  }}
                />
              )}
              {showPrice && nextItem.price && (
                <InfoChip
                  icon={DollarSign}
                  label="Default price"
                  value={`$${(nextItem.price * (nextItem.quantity || 1)).toFixed(2)}`}
                  tint="green"
                />
              )}
              {showAisle && nextItem.aisle && (
                <InfoChip icon={MapPin} label="Aisle" value={nextItem.aisle} tint="blue" />
              )}
              {showAisle && !nextItem.aisle && predictedAisle && (
                <InfoChip
                  icon={MapPin}
                  label={`Most likely aisle${aisleConfidence ? ` · ${Math.round(aisleConfidence * 100)}%` : ''}`}
                  value={`Aisle ${predictedAisle}`}
                  tint="amber"
                />
              )}
              {/* Unit chip — same QuickUnitPicker the list rows use */}
              {onUnitChange && (
                <InfoChip
                  icon={Scale}
                  label="Unit"
                  value={nextItem.unit || 'item'}
                  tint="orange"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setUnitPick({ cx: r.left + r.width / 2, top: r.top, bottom: r.bottom });
                  }}
                />
              )}
            </div>
            
            {/* Note Display */}
            {nextItem.notes && (
              <div className="mt-3 p-3 bg-yellow-50 dark:bg-yellow-900/20 border-l-4 border-yellow-400 rounded">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 flex-1">
                    <FileText className="w-4 h-4 text-yellow-600 dark:text-yellow-400 mt-0.5 flex-shrink-0" />
                    <FormattedNote 
                      text={nextItem.notes} 
                      className="text-sm text-yellow-800 dark:text-yellow-200"
                    />
                  </div>
                  {onRemoveNote && (
                    <button
                      onClick={() => onRemoveNote(nextItem)}
                      className="px-3 py-1 bg-red-500 hover:bg-red-600 text-white text-xs font-semibold rounded transition-colors flex-shrink-0"
                      title="Remove note"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </motion.div>

        {/* Section separator */}
        <div className="border-t-2 border-dashed border-green-300/70 dark:border-green-700/60 mb-3" />

        {/* Up Next Preview - Moved here */}
        {peekNextItem && (
          <div className="mb-3 p-3 bg-gradient-to-r from-green-50 to-blue-50 dark:from-green-900/20 dark:to-blue-900/20 border-2 border-green-300 dark:border-green-700 rounded-lg">
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold text-green-700 dark:text-green-300">Up Next:</span>
              <ItemIcon icon={peekNextItem.item_icon} />
              <span className="font-semibold text-gray-900 dark:text-white flex-1">{peekNextItem.item_name}</span>
              {peekNextItem.aisle && (
                <span className="text-xs bg-green-500 text-white px-2 py-1 rounded font-bold">
                  Aisle {peekNextItem.aisle}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Action Buttons - Organized in Groups */}
        <div className="space-y-3">
          {/* Quick Price Entry — a widget with standard controls: hide pill
              + settings gear (size / auto-hide / enable live in the
              looking-for-next widget schema). Controls sit inline in the
              header (not corner chips) so they never overlap on mobile. */}
          {!isChecked && !priceEnabled && (
            <div className="flex items-center justify-between gap-2 py-1.5 px-3 rounded-xl border border-dashed border-blue-300 dark:border-blue-700 text-blue-400 dark:text-blue-500">
              <button type="button" onClick={() => setWSetting('priceWidgetEnabled', true)}
                className="flex items-center gap-2 text-[11px] font-medium hover:text-blue-600 dark:hover:text-blue-300 transition-colors">
                <Eye className="w-3.5 h-3.5" /> Quick Price hidden — show
              </button>
              <WidgetSettingsButton widgetId="looking-for-next" fields={['priceWidgetEnabled', 'priceWidgetSize', 'priceControlsAutoHide']} />
            </div>
          )}
          {!isChecked && priceEnabled && (
            <div className={`bg-blue-50 dark:bg-blue-900/20 border-2 border-blue-300 dark:border-blue-700 rounded-lg ${PZ.box}`}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <DollarSign className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  <span className={`${PZ.head} font-semibold text-blue-700 dark:text-blue-300`}>
                    Quick Price Entry
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {(!priceAutoHide || priceControlsOpen) && showPriceInput && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowPriceInput(false);
                      }}
                      className="px-2.5 py-1 sm:px-3 bg-gray-500 hover:bg-gray-600 text-white text-[11px] sm:text-xs font-semibold rounded-lg transition-colors"
                    >
                      ← Back
                    </button>
                  )}
                  {(!priceAutoHide || priceControlsOpen) && quickPrice && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setQuickPrice('');
                      }}
                      className="px-2.5 py-1 sm:px-3 bg-red-500 hover:bg-red-600 text-white text-[11px] sm:text-xs font-semibold rounded-lg transition-colors"
                    >
                      Clear
                    </button>
                  )}
                  {priceAutoHide && (
                    <button
                      type="button"
                      onClick={() => setPriceControlsOpen((v) => !v)}
                      title={priceControlsOpen ? 'Hide price controls' : 'Show price controls'}
                      className={`w-6 h-6 rounded-full flex items-center justify-center border transition-colors ${priceControlsOpen ? 'bg-blue-500 border-blue-600 text-white' : 'bg-white dark:bg-gray-800 border-blue-300 dark:border-blue-700 text-blue-500'}`}
                    >
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${priceControlsOpen ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                  {/* Standard widget chrome — settings gear + hide, inline
                      and small so mobile headers never overlap. */}
                  <WidgetSettingsButton widgetId="looking-for-next" fields={['priceWidgetEnabled', 'priceWidgetSize', 'priceControlsAutoHide']} />
                  <button
                    type="button"
                    onClick={() => setWSetting('priceWidgetEnabled', false)}
                    title="Hide Quick Price widget"
                    className="w-5 h-5 rounded-full bg-white dark:bg-gray-800 border border-blue-300 dark:border-blue-700 flex items-center justify-center text-blue-400 hover:text-blue-600"
                  >
                    <EyeOff className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Current Price Display - Clickable with Last Price */}
              <div className="mb-2">
                {showPriceInput && (
                  <>
                    {/* Mobile: Bottom sheet (no backdrop) */}
                    {deviceType === 'mobile' && (
                      <Portal><div className="fixed bottom-0 left-0 right-0 z-[101]">
                        <CustomNumberPad
                          value={quickPrice}
                          onChange={setQuickPrice}
                          device="mobile"
                        onSave={async () => {
                          // Handle empty, null, or invalid input as 0.00
                          let priceValue = 0;
                          if (quickPrice && quickPrice.trim() !== '') {
                            const parsed = parseFloat(quickPrice);
                            if (!isNaN(parsed) && parsed >= 0) {
                              priceValue = parsed;
                            }
                          }
                          
                          if (onPriceUpdate) {
                            const formattedPrice = priceValue.toFixed(2);
                            console.log(`Manual save: $${formattedPrice} for ${nextItem.item_name}`);
                            await onPriceUpdate(nextItem.id, parseFloat(formattedPrice));
                            setQuickPrice(''); // Reset to empty for next item
                            setShowPriceInput(false); // Close input after save
                          }
                        }}
                          onCancel={() => setShowPriceInput(false)}
                          maxDigits={6}
                        />
                      </div></Portal>
                    )}
                    
                    {/* Tablet: Centered widget - uses CustomNumberPad with device="tablet" */}
                    {deviceType === 'tablet' && (
                      <Portal><div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[101]">
                        <CustomNumberPad
                          value={quickPrice}
                          onChange={setQuickPrice}
                          device="tablet"
                          onSave={async () => {
                            // Handle empty, null, or invalid input as 0.00
                            let priceValue = 0;
                            if (quickPrice && quickPrice.trim() !== '') {
                              const parsed = parseFloat(quickPrice);
                              if (!isNaN(parsed) && parsed >= 0) {
                                priceValue = parsed;
                              }
                            }
                            
                            if (onPriceUpdate) {
                              const formattedPrice = priceValue.toFixed(2);
                              console.log(`Manual save: $${formattedPrice} for ${nextItem.item_name}`);
                              await onPriceUpdate(nextItem.id, parseFloat(formattedPrice));
                              setQuickPrice(''); // Reset to empty for next item
                              setShowPriceInput(false); // Close input after save
                            }
                          }}
                          onCancel={() => setShowPriceInput(false)}
                          maxDigits={6}
                        />
                      </div></Portal>
                    )}

                    {/* Desktop: Draggable widget */}
                    {deviceType === 'desktop' && (
                      <Portal><div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[101]">
                        <CustomNumberPad
                          value={quickPrice}
                          onChange={setQuickPrice}
                          device="desktop"
                          onSave={async () => {
                            // Handle empty, null, or invalid input as 0.00
                            let priceValue = 0;
                            if (quickPrice && quickPrice.trim() !== '') {
                              const parsed = parseFloat(quickPrice);
                              if (!isNaN(parsed) && parsed >= 0) {
                                priceValue = parsed;
                              }
                            }
                            
                            if (onPriceUpdate) {
                              const formattedPrice = priceValue.toFixed(2);
                              console.log(`Manual save: $${formattedPrice} for ${nextItem.item_name}`);
                              await onPriceUpdate(nextItem.id, parseFloat(formattedPrice));
                              setQuickPrice(''); // Reset to empty for next item
                              setShowPriceInput(false); // Close input after save
                            }
                          }}
                          onCancel={() => setShowPriceInput(false)}
                          maxDigits={6}
                        />
                      </div></Portal>
                    )}
                  </>
                )}
                
                {!showPriceInput && (
                  <div 
                    onClick={() => {
                      setQuickPrice(''); // Clear price when opening number pad
                      setShowPriceInput(true);
                    }}
                    className="cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-900/10 p-2 rounded-lg transition-colors"
                  >
                    <div className="flex items-baseline gap-3">
                      <div className={`${PZ.price} font-bold text-blue-600 dark:text-blue-400`}>
                        ${quickPrice || '0.00'}
                      </div>
                      {nextItem.price && (
                        <div className="px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full text-sm font-bold">
                          ${parseFloat(nextItem.price).toFixed(2)}
                        </div>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="text-sm font-bold text-blue-600 dark:text-blue-400 bg-blue-100 dark:bg-blue-900/40 px-2 py-1 rounded">
                        Buying {formatQuantityPlain(nextItem.quantity || 1)} {nextItem.unit || 'item'}{(nextItem.quantity || 1) > 1 ? 's' : ''}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-gray-500">• Click to edit</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Use Last Price Button - Kept, others removed */}
              {nextItem.price && !showPriceInput && (
                <div className="mb-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setQuickPrice(parseFloat(nextItem.price).toFixed(2));
                    }}
                    className="w-full py-2 px-3 bg-blue-500 hover:bg-blue-600 text-white rounded font-semibold transition-all text-sm"
                    title="Use last price"
                  >
                    💡 Use Last Price (${parseFloat(nextItem.price).toFixed(2)})
                  </button>
                </div>
              )}

              {/* Quick adjust chips - save immediately (collapses behind
                  the chevron toggle when auto-hide is on) */}
              {!showPriceInput && (!priceAutoHide || priceControlsOpen) && (
                <div className="grid grid-cols-5 gap-1.5">
                  <button
                    onClick={(e) => { e.stopPropagation(); adjustPrice(-1); }}
                    className={`${PZ.chip} px-1 rounded-lg bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 font-bold hover:bg-red-200 dark:hover:bg-red-900/50 active:scale-95 transition-all`}
                  >
                    -$1
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); adjustPrice(-0.5); }}
                    className={`${PZ.chip} px-1 rounded-lg bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400 font-bold hover:bg-orange-200 dark:hover:bg-orange-900/50 active:scale-95 transition-all`}
                  >
                    -50¢
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); adjustPrice(0.5); }}
                    className={`${PZ.chip} px-1 rounded-lg bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 font-bold hover:bg-green-200 dark:hover:bg-green-900/50 active:scale-95 transition-all`}
                  >
                    +50¢
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); adjustPrice(1); }}
                    className={`${PZ.chip} px-1 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 font-bold hover:bg-emerald-200 dark:hover:bg-emerald-900/50 active:scale-95 transition-all`}
                  >
                    +$1
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); savePriceValue(0); }}
                    className={`${PZ.chip} px-1 rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 font-bold hover:bg-gray-300 dark:hover:bg-gray-600 active:scale-95 transition-all`}
                    title="Mark as free / $0"
                  >
                    Free
                  </button>
                </div>
              )}
            </div>
          )}
          
          {/* Section separator */}
          <div className="border-t-2 border-dashed border-green-300/70 dark:border-green-700/60" />

          {/* Quick Actions — Cycle + More toggle. More expands an inline
              action tray (same on every device — no radial menu, no sheet) */}
          <div className="flex items-center justify-center gap-4">
            {(onCycle || onSkip) && (
              <motion.button
                whileTap={{ scale: 0.94, y: 2 }}
                whileHover={{ scale: 1.04, y: -1 }}
                onClick={() => {
                  // release to the real next item (resync check state)
                  if (heldItem) { setHeldItem(null); setIsChecked(incomingItem?.is_checked || false); return; }
                  (onCycle ? onCycle : onSkip)?.(nextItem);
                }}
                className="flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-br from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500 text-white rounded-2xl border-2 border-b-4 border-orange-300/60 border-b-orange-800 font-semibold shadow-lg hover:shadow-xl transition-shadow min-h-[48px]"
                title={heldItem ? 'Move on to the next item' : 'Cycle to the next item — loops back around'}
              >
                <Repeat className="w-5 h-5" />
                <span className="text-sm sm:text-base">{heldItem ? 'Next' : 'Cycle'}</span>
              </motion.button>
            )}

            <motion.button
              whileTap={{ scale: 0.94, y: 2 }}
              whileHover={{ scale: 1.04 }}
              onClick={() => setShowMoreActions((v) => !v)}
              className={`flex items-center justify-center gap-2 px-5 py-2.5 text-white rounded-2xl border-2 border-b-4 font-semibold shadow-lg hover:shadow-xl transition-all min-h-[48px] ${
                showMoreActions
                  ? 'bg-gradient-to-br from-slate-700 to-slate-900 border-slate-500/60 border-b-slate-950'
                  : 'bg-gradient-to-br from-slate-600 to-slate-700 hover:from-slate-500 hover:to-slate-600 border-slate-400/50 border-b-slate-900'
              }`}
              title={showMoreActions ? 'Hide actions' : 'More actions'}
              aria-expanded={showMoreActions}
            >
              <motion.span
                animate={{ rotate: showMoreActions ? 180 : 0 }}
                transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                className="flex"
              >
                <ChevronDown className="w-5 h-5" />
              </motion.span>
              <span className="text-sm sm:text-base">More</span>
            </motion.button>
          </div>

          {/* Inline action tray — expands as a horizontal scroll strip
              of pill actions; stays open until the More button toggles
              it shut, so several actions can fire in a row. */}
          <AnimatePresence>
            {showMoreActions && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                className="overflow-hidden"
              >
                <div className="flex gap-2 pt-3 overflow-x-auto scrollbar-3d pb-1 -mx-1 px-1">
                  {moreActions.map((action, i) => {
                    const Icon = action.icon;
                    return (
                      <motion.button
                        key={action.label}
                        type="button"
                        initial={{ opacity: 0, x: -12, scale: 0.9 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        transition={{ delay: i * 0.03, type: 'spring', stiffness: 400, damping: 24 }}
                        whileTap={{ scale: 0.92 }}
                        onClick={() => action.onClick?.()}
                        className={`${action.color} text-white rounded-xl px-3.5 py-2.5 flex items-center gap-2 shadow-md shrink-0 min-h-[48px]`}
                      >
                        <Icon className="w-5 h-5 shrink-0" />
                        <span className="text-xs font-semibold whitespace-nowrap">{action.label}</span>
                      </motion.button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Same Aisle Items - Grouped for efficiency */}
        {sameAisleItems.length > 0 && (
          <div className="mt-4 pt-4 border-t-2 border-green-300 dark:border-green-700 bg-green-50 dark:bg-green-900/10 -mx-4 px-4 pb-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span className="text-2xl">💡</span>
                <div>
                  <p className="text-sm font-bold text-green-700 dark:text-green-300">
                    Grab These Too!
                  </p>
                  <p className="text-xs text-green-600 dark:text-green-400">
                    {sameAisleItems.length} more {sameAisleItems.length === 1 ? 'item' : 'items'} in {nextItem.aisle ? `Aisle ${nextItem.aisle}` : (nextItem.category_name || nextItem.category || 'this area')}
                  </p>
                </div>
              </div>
            </div>
            <div 
              ref={grabTheseScrollRef}
              className="max-h-[400px] overflow-y-auto space-y-2 pr-2 scrollbar-hybrid"
            >
              {sameAisleItems.map((item, index) => {
                // Full item-action surface — same handlers the real list
                // rows use (check, edit, note, copy/move, N/A, remove)
                const rowActions = [
                  { icon: Check, label: item.is_checked ? 'Uncheck item' : 'Check off', onClick: () => onCheck?.(item) },
                  onToggleSplurge && { icon: Sparkles, label: item.is_splurge ? 'Remove splurge mark' : 'Mark as splurge', color: 'text-rose-500', onClick: () => onToggleSplurge(item) },
                  onEdit && { icon: Edit2, label: 'Edit', onClick: () => onEdit(item) },
                  onAddNote && { icon: FileText, label: 'Add note', onClick: () => onAddNote(item) },
                  onCopyMove && { icon: Store, label: 'Copy / move to list', onClick: () => onCopyMove(item) },
                  onMarkUnavailable && { icon: AlertCircle, label: 'Mark unavailable', onClick: () => onMarkUnavailable(item) },
                  { separator: true },
                  onDeferItem && { icon: Trash2, label: 'Remove', color: 'text-red-500', onClick: () => onDeferItem(item) },
                ].filter(Boolean);
                return (
                <CustomContextMenu key={item.id} items={rowActions} trigger="both">
                <CustomSwipeActions
                  disabled={deviceType === 'desktop'}
                  leftActions={[
                    onEdit && { icon: Edit2, color: 'bg-blue-500', bgColor: 'rgba(59, 130, 246, 1)', onClick: () => onEdit(item) },
                    onAddNote && { icon: FileText, color: 'bg-teal-500', bgColor: 'rgba(20, 184, 166, 1)', onClick: () => onAddNote(item) },
                  ].filter(Boolean)}
                  rightActions={[
                    onDeferItem && { icon: Trash2, color: 'bg-red-500', bgColor: 'rgba(239, 68, 68, 1)', onClick: () => onDeferItem(item) },
                  ].filter(Boolean)}
                >
                <motion.div
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.05 }}
                  layout
                  className={`bg-white dark:bg-gray-800 border-2 rounded-lg p-3 flex items-center gap-3 ${
                    item.is_checked
                      ? 'border-green-400 dark:border-green-600 bg-green-50 dark:bg-green-900/20'
                      : item.is_splurge
                      ? 'border-rose-300 dark:border-rose-600 bg-rose-50 dark:bg-rose-900/20'
                      : 'border-gray-200 dark:border-gray-700 hover:border-green-300 dark:hover:border-green-600'
                  }`}
                >
                  {/* Checkbox */}
                  <motion.button
                    onClick={() => {
                      // Trigger flying animation before checking
                      if (!item.is_checked && triggerFlyingAnimation && sameAisleIconRefs.current[item.id]) {
                        triggerFlyingAnimation(item, sameAisleIconRefs.current[item.id]);
                        playSound('pop'); // Play pop sound when item flies to cart
                      }
                      onCheck && onCheck(item);
                    }}
                    whileTap={{ scale: 0.9 }}
                    className={`w-8 h-8 rounded border-2 flex items-center justify-center flex-shrink-0 transition-all ${
                      item.is_checked
                        ? 'bg-green-500 border-green-600 shadow-md shadow-green-500/50'
                        : 'bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600'
                    }`}
                  >
                    {item.is_checked && (
                      <motion.div
                        initial={{ scale: 0, rotate: -180, opacity: 0 }}
                        animate={{ scale: 1, rotate: 0, opacity: 1 }}
                        transition={{ type: "spring", stiffness: 300, damping: 15 }}
                      >
                        <Check className="w-5 h-5 text-white" strokeWidth={3} />
                      </motion.div>
                    )}
                  </motion.button>

                  {/* Item Info */}
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span 
                      ref={el => sameAisleIconRefs.current[item.id] = el}
                      className="text-2xl flex-shrink-0"
                    >
                      <ItemIcon icon={item.item_icon} />
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className={`font-medium truncate ${
                        item.is_checked
                          ? 'text-gray-500 dark:text-gray-400 line-through'
                          : 'text-gray-900 dark:text-white'
                      }`}>
                        {item.item_name}
                      </p>
                      {/* Detail chips — category / aisle / expiry so the row
                          carries the same context as the main card */}
                      <div className="flex items-center gap-1 flex-wrap mt-0.5">
                        {(item.category_name || item.category) && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                            {item.category_name || item.category}
                          </span>
                        )}
                        {item.aisle && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">
                            Aisle {item.aisle}{item.aisle_name ? ` · ${item.aisle_name}` : ''}
                          </span>
                        )}
                        {(item.expiration_date || item.expiry_date) && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                            {new Date(item.expiration_date || item.expiry_date).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Quantity stepper — mini version of the main card's
                      colored-tile stepper */}
                  {onQuantityChange && !item.is_checked && (
                    <div className="flex items-center gap-1 flex-shrink-0 bg-white dark:bg-gray-800 rounded-xl border-2 border-b-4 border-gray-200 dark:border-gray-600 border-b-gray-300 dark:border-b-gray-500 px-1 py-0.5">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.82 }}
                        onClick={() => onQuantityChange(item, -1)}
                        className="w-6 h-6 rounded-lg flex items-center justify-center bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/50 transition-colors"
                        title="Decrease quantity"
                      >
                        <Minus className="w-3.5 h-3.5" strokeWidth={2.75} />
                      </motion.button>
                      <span className="text-xs font-bold text-gray-800 dark:text-gray-200 min-w-[2.5rem] text-center">
                        {formatQuantityPlain(item.quantity || 1)}{item.unit ? ` ${item.unit}` : ''}
                      </span>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.82 }}
                        onClick={() => onQuantityChange(item, 1)}
                        className="w-6 h-6 rounded-lg flex items-center justify-center bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400 hover:bg-green-200 dark:hover:bg-green-900/50 transition-colors"
                        title="Increase quantity"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={2.75} />
                      </motion.button>
                    </div>
                  )}
                  {(!onQuantityChange || item.is_checked) && item.quantity && (
                    <span className="text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">
                      {formatQuantityPlain(item.quantity)} {item.unit || ''}
                    </span>
                  )}

                  {/* Price if available */}
                  {item.price && (
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-bold text-gray-900 dark:text-white">
                        ${(item.price * (item.quantity || 1)).toFixed(2)}
                      </p>
                    </div>
                  )}
                </motion.div>
                </CustomSwipeActions>
                </CustomContextMenu>
                );
              })}
            </div>
            
            {/* Total for aisle items */}
            {sameAisleItems.some(item => item.price) && (
              <div className="mt-3 pt-3 border-t border-green-200 dark:border-green-700 flex items-center justify-between">
                <p className="text-sm font-semibold text-green-700 dark:text-green-300">
                  Aisle Total:
                </p>
                <p className="text-lg font-bold text-green-700 dark:text-green-300">
                  ${sameAisleItems.reduce((sum, item) => 
                    sum + ((item.price || 0) * (item.quantity || 1)), 0
                  ).toFixed(2)}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right-click menu — same actions as the More button */}
      <Portal><AnimatePresence>
        {ctxMenu && (
          <>
            <div
              className="fixed inset-0 z-[100]"
              onClick={() => setCtxMenu(null)}
              onContextMenu={(e) => { e.preventDefault(); setCtxMenu(null); }}
            />
            <Popup x={ctxMenu.x} y={ctxMenu.y} width={208}
              className="z-[101] w-52 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-2xl py-1.5 text-sm"
              sheetClassName="bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 p-3"
            >
              <div onClick={(e) => e.stopPropagation()}>
                {moreActions.map((a, i) => {
                  const Icon = a.icon;
                  return (
                    <button key={i}
                      onClick={() => { setCtxMenu(null); if (a.onClick) a.onClick(); }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
                    >
                      <Icon className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                      {a.label}
                    </button>
                  );
                })}
              </div>
            </Popup>
          </>
        )}
      </AnimatePresence></Portal>

    </motion.div>

      {/* Anchored quick-category picker for the current next item —
          canonical categories + auto-detect, no dimming backdrop */}
      <AnimatePresence>
        {showCategoryPicker && (
          <QuickCategoryPicker
            itemName={nextItem.item_name}
            currentCategory={nextItem.category_name || nextItem.category}
            anchor={catAnchor}
            onSelect={(cat) => onCategoryChange?.(nextItem, cat)}
            onClose={() => setShowCategoryPicker(false)}
          />
        )}
      </AnimatePresence>

      {/* Anchored quick-aisle picker — configured store aisles as named
          chips, MDL prediction, custom number */}
      <AnimatePresence>
        {aislePick && (
          <QuickAislePicker
            itemName={nextItem.item_name}
            currentAisle={nextItem.aisle}
            currentAisleName={nextItem.aisle_name}
            storeName={storeName}
            anchor={aislePick}
            onSelect={(num, name) => reportAisle(num, name)}
            onClear={() => reportAisle(null, null)}
            onClose={() => setAislePick(null)}
          />
        )}
      </AnimatePresence>

      {/* Anchored quick-unit picker — same control the list rows expose */}
      <AnimatePresence>
        {unitPick && onUnitChange && (
          <QuickUnitPicker
            itemName={nextItem.item_name}
            currentUnit={nextItem.unit}
            anchor={unitPick}
            onSelect={(u) => { onUnitChange(nextItem, u); setUnitPick(null); }}
            onClear={() => { onUnitChange(nextItem, null); setUnitPick(null); }}
            onClose={() => setUnitPick(null)}
          />
        )}
      </AnimatePresence>

      {/* Anchored quick-icon picker for the current next item */}
      <AnimatePresence>
        {iconPick && onIconChange && (
          <QuickIconPicker
            item={nextItem}
            anchor={iconPick}
            currentIcon={nextItem.item_icon}
            onSelect={(icon) => {
              onIconChange(nextItem, icon);
              setIconPick(null);
            }}
            onClose={() => setIconPick(null)}
          />
        )}
      </AnimatePresence>

      {/* Spacing bar — visual break between the suggestion card and the list */}
      <div className="mx-auto -mt-4 mb-6 h-1.5 w-28 rounded-full bg-gradient-to-r from-transparent via-green-400/70 to-transparent dark:via-green-600/70" />
    </>
  );
};

export default NextItemSuggestion;
