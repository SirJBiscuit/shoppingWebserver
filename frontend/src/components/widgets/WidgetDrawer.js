import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Eye, EyeOff, ArrowLeftRight, RotateCcw, Settings2, ShieldCheck, Crosshair, LayoutGrid } from 'lucide-react';
import { WIDGETS, widgetById } from '../../widgets/widgetSchema';
import { trackWidget, track } from '../../services/learning';
import { Portal } from '../../utils/autoPlacement';

/**
 * WidgetDrawer — the widget picker: every registered dashboard widget in
 * one slide-out, grouped by the column it currently lives in.
 *
 * Per-widget actions:
 *   eye      hide/show (same useHiddenWidgets pref as the corner eye-off)
 *   ⇄        hop to the other column (same write path as the arrow pad)
 *   target   scroll the live widget into view
 *
 * "Reset layout" restores default order + unhides everything.
 * All actions log widget.* learning events so AdminMDL sees which
 * widgets users keep vs. bury.
 */
const WidgetDrawer = ({
  open, onClose,
  mainIds, sidebarIds,
  isHidden, hide, unhide,
  isAvailable, moveToZone, onResetLayout, onLocate,
}) => {
  // ESC closes
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const row = (wid) => {
    const meta = widgetById(wid);
    if (!meta) return null;
    const hidden = isHidden(wid);
    const available = isAvailable(wid);
    const inSidebar = sidebarIds.includes(wid);
    return (
      <div
        key={wid}
        className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border transition-colors ${
          hidden
            ? 'border-dashed border-gray-300 dark:border-gray-600 bg-gray-50/60 dark:bg-gray-800/40'
            : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800'
        } ${available ? '' : 'opacity-55'}`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] font-semibold text-gray-800 dark:text-gray-100 truncate">{meta.label}</span>
            {meta.adminOnly && (
              <span title="Admin only"><ShieldCheck className="w-3 h-3 text-amber-500" /></span>
            )}
            {meta.settings?.length > 0 && (
              <span title={`${meta.settings.length} settings`} className="flex items-center gap-0.5 text-[9px] text-gray-400">
                <Settings2 className="w-3 h-3" />
              </span>
            )}
            {!available && (
              <span className="text-[8px] font-bold uppercase px-1 py-px rounded bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400">inactive</span>
            )}
          </div>
          {meta.desc && <div className="text-[10px] text-gray-400 dark:text-gray-500 truncate">{meta.desc}</div>}
        </div>
        <button
          type="button"
          title={`Locate ${meta.label}`}
          onClick={() => { onLocate(wid); trackWidget(wid, 'drawer.locate'); }}
          className="p-1.5 rounded-lg text-gray-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-colors"
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title={inSidebar ? 'Move to main column' : 'Move to sidebar'}
          onClick={() => { moveToZone(wid); trackWidget(wid, 'drawer.zone_hop', { to: inSidebar ? 'main' : 'sidebar' }); }}
          className="p-1.5 rounded-lg text-gray-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-colors"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title={hidden ? `Show ${meta.label}` : `Hide ${meta.label}`}
          onClick={() => { (hidden ? unhide : hide)(wid); trackWidget(wid, hidden ? 'drawer.show' : 'drawer.hide'); }}
          className={`p-1.5 rounded-lg transition-colors ${
            hidden
              ? 'text-primary-500 bg-primary-50 dark:bg-primary-900/30 hover:bg-primary-100 dark:hover:bg-primary-900/50'
              : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
          }`}
        >
          {hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>
      </div>
    );
  };

  const section = (title, ids) => {
    const known = ids.filter((wid) => widgetById(wid));
    if (!known.length) return null;
    return (
      <div className="mb-4">
        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-1.5 px-0.5">
          {title}
        </div>
        <div className="space-y-1.5">{known.map(row)}</div>
      </div>
    );
  };

  // Widgets that exist in the registry but aren't placed in either column
  const unplaced = WIDGETS.map((w) => w.id).filter((id) => !mainIds.includes(id) && !sidebarIds.includes(id));

  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-[95] bg-black/30 backdrop-blur-[1px]"
              onClick={onClose}
            />
            <motion.aside
              initial={{ x: 340 }} animate={{ x: 0 }} exit={{ x: 340 }}
              transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              className="fixed right-0 top-0 z-[96] h-full w-80 max-w-[90vw] bg-gray-50 dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700 shadow-2xl flex flex-col"
            >
              <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-200 dark:border-gray-700">
                <LayoutGrid className="w-4 h-4 text-primary-500" />
                <h2 className="text-sm font-bold text-gray-900 dark:text-white">Widgets</h2>
                <span className="text-[10px] text-gray-400">{WIDGETS.length} available</span>
                <button
                  type="button" onClick={onClose} title="Close"
                  className="ml-auto p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-3">
                {section('Main column', mainIds)}
                {section('Sidebar', sidebarIds)}
                {section('Not placed', unplaced)}
                <p className="px-1 text-[10px] leading-relaxed text-gray-400 dark:text-gray-500">
                  Drag widgets by their grip to reorder, or use the ⇄ button to move them between columns.
                  Hidden widgets collapse to a pill on the dashboard.
                </p>
              </div>

              <div className="p-3 border-t border-gray-200 dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => { onResetLayout(); track('widget.drawer', { action: 'reset_layout' }); }}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-full text-xs font-semibold text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-red-300 hover:text-red-500 dark:hover:border-red-800 transition-all hover:scale-[1.02] active:scale-95"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset layout &amp; unhide all
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </Portal>
  );
};

export default WidgetDrawer;
