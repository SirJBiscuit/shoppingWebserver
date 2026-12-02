import React, { useState, useRef } from 'react';
import { MapPin, ArrowRight, Check, SkipForward, EyeOff, Edit2, Undo, X, Plus, Minus, Eye, FileText, AlertCircle, Store, HelpCircle, DollarSign, ArrowLeft, MoreHorizontal, Repeat } from 'lucide-react';
import WidgetChip from './WidgetChip';
import { motion, AnimatePresence } from 'framer-motion';
import { formatQuantityPlain } from '../utils/formatQuantity';
import { playSound } from '../utils/soundEffects';
import FormattedNote from './FormattedNote';
import CustomNumberPad from './CustomNumberPad';
import CustomRadialMenu from './CustomRadialMenu';
import { useEditor } from '../contexts/EditorContext';
import { EditableContainer } from './editor/EditorOverlay';
import { Portal, Popup } from '../utils/autoPlacement';
import ItemIcon from './ItemIcon';
import QuickCategoryPicker from './QuickCategoryPicker';
import QuickIconPicker from './QuickIconPicker';
import QuickAislePicker from './QuickAislePicker';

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
  nextItem, 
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
  const [isChecked, setIsChecked] = useState(nextItem?.is_checked || false);
  const [quickPrice, setQuickPrice] = useState(nextItem?.price ? nextItem.price.toString() : '');
  const [showPriceInput, setShowPriceInput] = useState(false);
  const [priceSetTime, setPriceSetTime] = useState(null);
  const [predictedAisle, setPredictedAisle] = useState(null);
  const [aisleConfidence, setAisleConfidence] = useState(null);
  const [showMoreActions, setShowMoreActions] = useState(false);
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

  // Shared "more actions" list - radial menu on desktop/tablet, sheet on mobile
  const moreActions = [
    onSkip && { icon: SkipForward, label: 'Skip', onClick: () => onSkip(nextItem), color: 'bg-gradient-to-br from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800', show: true },
    onEdit && { icon: Edit2, label: 'Edit', onClick: () => onEdit(nextItem), color: 'bg-gradient-to-br from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700', show: true },
    onJumpToItem && { icon: ArrowRight, label: 'Go To', onClick: () => onJumpToItem(nextItem), color: 'bg-gradient-to-br from-purple-500 to-purple-600 hover:from-purple-600 hover:to-purple-700', show: true },
    { icon: ArrowLeft, label: 'Back', onClick: onBack, color: onBack ? 'bg-gradient-to-br from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800' : 'bg-gradient-to-br from-gray-400 to-gray-500', show: true },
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

  return (
    <>
    <motion.div
      data-looking-for-next
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      className="mb-6 w-full max-w-full bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border-2 border-green-300 dark:border-green-700 rounded-xl shadow-lg relative overflow-hidden transition-all duration-300"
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

        {/* Item Info Row - Mobile Responsive (right-click opens actions) */}
        <div
          className="flex items-start gap-3 sm:gap-4 mb-3"
          onContextMenu={(e) => {
            if (!moreActions.length) return;
            e.preventDefault();
            setCtxMenu({ x: e.clientX, y: e.clientY });
          }}
        >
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
            <ItemIcon icon={nextItem.item_icon} emojiClass="text-5xl sm:text-6xl" imgClass="w-14 h-14 sm:w-16 sm:h-16 rounded-xl object-cover" />
          </button>
          
          <div className="flex-1 min-w-0">
            {/* Item Name */}
            <h3 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white leading-tight mb-2">
              {nextItem.item_name}
            </h3>

            {/* Mobile: Quantity and Checkbox stacked below name */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              {/* Quantity Controls */}
              <div className="flex items-center gap-1.5 sm:gap-2 bg-gray-100 dark:bg-gray-800 rounded-lg sm:rounded-xl px-2 sm:px-3 py-1.5 sm:py-2 shadow-md">
                <button
                  onClick={() => {
                    if (onQuantityChange) {
                      onQuantityChange(nextItem, -1);
                    }
                  }}
                  className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg bg-white dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors flex-shrink-0"
                >
                  <Minus className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
                <span className="text-base sm:text-lg font-bold text-gray-900 dark:text-white min-w-[60px] sm:min-w-[80px] text-center">
                  {formatQuantityPlain(nextItem.quantity || 1)} {nextItem.unit || ''}
                </span>
                <button
                  onClick={() => {
                    if (onQuantityChange) {
                      onQuantityChange(nextItem, 1);
                    }
                  }}
                  className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg bg-white dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors flex-shrink-0"
                >
                  <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </div>

              {/* Found checkbox — same 3D spring check as the list rows,
                  scaled up so it stays the primary action on this card */}
              <motion.button
                ref={checkboxRef}
                onClick={async () => {
                  setIsChecked(true);
                  playSound('check');
                  const priceValue = parseFloat(quickPrice);
                  if (!isNaN(priceValue) && priceValue >= 0 && onPriceUpdate) {
                    await onPriceUpdate(nextItem.id, priceValue);
                  }

                  // Trigger checkmark animation from this button to the item's checkbox
                  if (triggerCheckmarkAnimation && checkboxRef.current && nextItem) {
                    // Find the target checkbox in the item list
                    const targetCheckbox = document.querySelector(`[data-item-checkbox="${nextItem.id}"]`);
                    if (targetCheckbox) {
                      triggerCheckmarkAnimation(nextItem, checkboxRef.current, targetCheckbox);
                    }
                  }

                  if (onCheck) onCheck();
                }}
                className="flex items-center gap-3 flex-shrink-0 select-none"
                whileTap={{ scale: 0.92 }}
                title={isChecked ? 'Found!' : 'Mark item as found'}
              >
                <motion.span
                  animate={isChecked
                    ? { scale: [1, 1.25, 0.95, 1.05, 1], rotate: [0, -10, 10, -5, 0] }
                    : { scale: 1 }}
                  transition={{ duration: 0.45, ease: 'easeOut' }}
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl border-2 border-b-4 flex items-center justify-center transition-colors ${
                    isChecked
                      ? 'bg-green-500 border-green-500 border-b-green-700'
                      : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-500 border-b-gray-400 dark:border-b-gray-600 hover:border-green-400 dark:hover:border-green-500 hover:border-b-green-500'
                  }`}
                >
                  {isChecked && (
                    <motion.span
                      initial={{ scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 15 }}
                    >
                      <Check className="w-6 h-6 text-white" strokeWidth={4} />
                    </motion.span>
                  )}
                </motion.span>
                <span className={`font-bold text-sm sm:text-base ${
                  isChecked ? 'text-green-600 dark:text-green-400' : 'text-gray-700 dark:text-gray-300'
                }`}>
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
            
            {/* Store, Category, Price, Aisle Row - REORDERED */}
            <div className="flex items-center gap-3 flex-wrap mt-2">
              {storeName && (
                <div className="flex items-center gap-2 bg-blue-500 px-4 py-2 rounded-xl shadow-md">
                  <Store className="w-5 h-5 text-white" />
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-blue-100 leading-none">Shopping at</span>
                    <span className="text-base font-bold text-white leading-tight">{storeName}</span>
                  </div>
                </div>
              )}
              
              {/* Category - Always show if available — click to quick-change */}
              {showCategory && (nextItem.category_name || nextItem.category) && (
                <button
                  type="button"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setCatAnchor({ cx: r.left + r.width / 2, top: r.top, bottom: r.bottom });
                    setShowCategoryPicker(true);
                  }}
                  title="Change category"
                  className="flex items-center gap-2 bg-orange-500 hover:bg-orange-600 px-4 py-2 rounded-xl shadow-md transition-colors"
                >
                  <span className="text-base font-bold text-white">
                    📍 {nextItem.category_name || nextItem.category}
                  </span>
                </button>
              )}
              
              {/* Default Price */}
              {showPrice && nextItem.price && (
                <div className="flex items-center gap-2 bg-green-500 px-4 py-2 rounded-xl shadow-md">
                  <DollarSign className="w-5 h-5 text-white" />
                  <div className="flex flex-col">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-white/95 leading-none drop-shadow-sm">
                      Default Price
                    </span>
                    <span className={`text-lg font-bold text-white leading-tight`}>
                      ${(nextItem.price * (nextItem.quantity || 1)).toFixed(2)}
                    </span>
                  </div>
                </div>
              )}
              
              {/* Confirmed Aisle — blue/white badge */}
              {showAisle && nextItem.aisle && (
                <div className="flex items-center gap-2 bg-blue-600 px-4 py-2 rounded-xl shadow-md">
                  <MapPin className="w-5 h-5 text-white" />
                  <div className="flex flex-col">
                    <span className="text-xs text-blue-100 leading-none">Aisle</span>
                    <span className="text-lg font-bold text-white leading-tight">
                      {nextItem.aisle}
                    </span>
                  </div>
                </div>
              )}
              
              {/* Most Likely Aisle - Only show when we have a predicted aisle number from MDL */}
              {showAisle && !nextItem.aisle && predictedAisle && (
                <div className="flex items-center gap-2 bg-amber-500 px-4 py-2 rounded-xl shadow-md">
                  <MapPin className="w-5 h-5 text-white" />
                  <div className="flex flex-col">
                    <span className="text-xs text-amber-100 leading-none">
                      Most Likely Aisle {aisleConfidence && `(${Math.round(aisleConfidence * 100)}%)`}
                    </span>
                    <span className="text-lg font-bold text-white leading-tight">
                      Aisle {predictedAisle}
                    </span>
                  </div>
                </div>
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
        </div>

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
          {/* Quick Price Entry - Redesigned */}
          {!isChecked && (
            <div className="bg-blue-50 dark:bg-blue-900/20 border-2 border-blue-300 dark:border-blue-700 rounded-lg p-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <DollarSign className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  <label className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                    Quick Price Entry
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  {showPriceInput && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowPriceInput(false);
                      }}
                      className="px-3 py-1 bg-gray-500 hover:bg-gray-600 text-white text-xs font-semibold rounded-lg transition-colors"
                    >
                      ← Back
                    </button>
                  )}
                  {quickPrice && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setQuickPrice('');
                      }}
                      className="px-3 py-1 bg-red-500 hover:bg-red-600 text-white text-xs font-semibold rounded-lg transition-colors"
                    >
                      Clear
                    </button>
                  )}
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
                      <div className="text-3xl font-bold text-blue-600 dark:text-blue-400">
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

              {/* Quick adjust chips - save immediately */}
              {!showPriceInput && (
                <div className="grid grid-cols-5 gap-1.5">
                  <button
                    onClick={(e) => { e.stopPropagation(); adjustPrice(-1); }}
                    className="py-1.5 px-1 rounded-lg bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 text-xs font-bold hover:bg-red-200 dark:hover:bg-red-900/50 active:scale-95 transition-all"
                  >
                    -$1
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); adjustPrice(-0.5); }}
                    className="py-1.5 px-1 rounded-lg bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400 text-xs font-bold hover:bg-orange-200 dark:hover:bg-orange-900/50 active:scale-95 transition-all"
                  >
                    -50¢
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); adjustPrice(0.5); }}
                    className="py-1.5 px-1 rounded-lg bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 text-xs font-bold hover:bg-green-200 dark:hover:bg-green-900/50 active:scale-95 transition-all"
                  >
                    +50¢
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); adjustPrice(1); }}
                    className="py-1.5 px-1 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 text-xs font-bold hover:bg-emerald-200 dark:hover:bg-emerald-900/50 active:scale-95 transition-all"
                  >
                    +$1
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); savePriceValue(0); }}
                    className="py-1.5 px-1 rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-xs font-bold hover:bg-gray-300 dark:hover:bg-gray-600 active:scale-95 transition-all"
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

          {/* Quick Actions - Clean Layout */}
          <div className="flex items-center justify-center gap-3">
            {/* Cycle Button — rotate to the next item; wraps around,
                nothing gets hidden (real Skip lives in More actions) */}
            {(onCycle || onSkip) && (
              <motion.button
                whileTap={{ scale: 0.95 }}
                whileHover={{ scale: 1.05 }}
                onClick={() => (onCycle ? onCycle(nextItem) : onSkip(nextItem))}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-br from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white rounded-xl font-semibold shadow-lg hover:shadow-xl transition-shadow min-h-[44px]"
                title="Cycle to the next item — loops back around"
              >
                <Repeat className="w-5 h-5" />
                <span className="text-sm sm:text-base">Cycle</span>
              </motion.button>
            )}
            
            {/* More Actions - radial menu on desktop, bottom sheet on touch devices */}
            {deviceType === 'desktop' ? (
              <CustomRadialMenu
                primaryAction={{
                  icon: MoreHorizontal,
                  label: 'More Actions',
                  className: 'bg-gradient-to-br from-gray-600 to-gray-700 hover:from-gray-700 hover:to-gray-800'
                }}
                actions={moreActions}
                shape="list"
                size="md"
              />
            ) : (
              <motion.button
                whileTap={{ scale: 0.95 }}
                whileHover={{ scale: 1.05 }}
                onClick={() => setShowMoreActions(true)}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-br from-gray-600 to-gray-700 hover:from-gray-700 hover:to-gray-800 text-white rounded-xl font-semibold shadow-lg hover:shadow-xl transition-shadow min-h-[44px]"
                title="More actions"
              >
                <MoreHorizontal className="w-5 h-5" />
                <span className="text-sm sm:text-base">More</span>
              </motion.button>
            )}
          </div>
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
              {sameAisleItems.map((item, index) => (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.05 }}
                  layout
                  className={`bg-white dark:bg-gray-800 border-2 rounded-lg p-3 flex items-center gap-3 ${
                    item.is_checked 
                      ? 'border-green-400 dark:border-green-600 bg-green-50 dark:bg-green-900/20' 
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

                  {/* Quantity stepper — same handler as the main card */}
                  {onQuantityChange && !item.is_checked && (
                    <div className="flex items-center gap-1 flex-shrink-0 bg-gray-100 dark:bg-gray-700 rounded-lg px-1 py-0.5">
                      <button
                        onClick={() => onQuantityChange(item, -1)}
                        className="w-6 h-6 rounded flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 active:scale-90 transition-all"
                        title="Decrease quantity"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-xs font-bold text-gray-800 dark:text-gray-200 min-w-[2.5rem] text-center">
                        {formatQuantityPlain(item.quantity || 1)}{item.unit ? ` ${item.unit}` : ''}
                      </span>
                      <button
                        onClick={() => onQuantityChange(item, 1)}
                        className="w-6 h-6 rounded flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 active:scale-90 transition-all"
                        title="Increase quantity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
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
              ))}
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

      {/* Mobile More Actions - bottom sheet (mobile only) */}
      <Portal><AnimatePresence>
        {showMoreActions && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowMoreActions(false)}
              className="fixed inset-0 bg-black/20 z-[100]"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
              className="fixed bottom-0 inset-x-0 z-[101] bg-white dark:bg-gray-800 rounded-t-3xl shadow-2xl p-4 pb-8"
            >
              <div className="w-10 h-1 bg-gray-300 dark:bg-gray-600 rounded-full mx-auto mb-3" />
              <p className="text-center text-sm font-semibold text-gray-500 dark:text-gray-400 mb-3">
                More Actions
              </p>
              <div className="grid grid-cols-4 gap-2">
                {moreActions.map((action, index) => {
                  const Icon = action.icon;
                  return (
                    <motion.button
                      key={index}
                      whileTap={{ scale: 0.92 }}
                      onClick={() => {
                        setShowMoreActions(false);
                        if (action.onClick) action.onClick();
                      }}
                      className={`${action.color} text-white rounded-xl p-3 flex flex-col items-center justify-center gap-1.5 shadow-md min-h-[64px]`}
                    >
                      <Icon className="w-5 h-5" />
                      <span className="text-[11px] font-semibold leading-tight text-center">
                        {action.label}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </motion.div>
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
