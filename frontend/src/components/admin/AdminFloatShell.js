import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { X, Minus } from 'lucide-react';
import { Portal } from '../../utils/autoPlacement';
import PanelSwitcher from './PanelSwitcher';

/**
 * AdminFloatShell — shared draggable/minimizable window chrome for admin
 * rail panels. Wraps any panel content; matches the established float-panel
 * look (dark header, colored icon, drag from header).
 *
 *   <AdminFloatShell icon={Users} accent="blue" title="Users" width={720}
 *     tip-desc="Manage accounts" onClose={...}>{children}</AdminFloatShell>
 */
const ACCENT_TEXT = {
  amber: 'text-amber-400', blue: 'text-blue-400', cyan: 'text-cyan-400',
  emerald: 'text-emerald-400', indigo: 'text-indigo-400', violet: 'text-violet-400',
  rose: 'text-rose-400', teal: 'text-teal-400', slate: 'text-slate-400',
};

const AdminFloatShell = ({ icon: Icon, accent = 'slate', title, children, onClose, width = 680, height = 720, panelId }) => {
  const [pos, setPos] = useState(null);
  const [minimized, setMinimized] = useState(false);
  const drag = useRef(null);
  // On touch layouts panels go near-fullscreen — no room for free-floating.
  const mobile = typeof window !== 'undefined' && window.innerWidth < 768;

  const onPointerDown = (e) => {
    if (e.button !== 0 || e.target.closest('button, input, select, textarea, a')) return;
    const rect = e.currentTarget.parentElement.getBoundingClientRect();
    drag.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    const move = (ev) => {
      if (!drag.current) return;
      setPos({
        x: Math.min(Math.max(0, ev.clientX - drag.current.dx), window.innerWidth - 220),
        y: Math.min(Math.max(0, ev.clientY - drag.current.dy), window.innerHeight - 60),
      });
    };
    const up = () => { drag.current = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <Portal>
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 12 }}
        transition={{ duration: 0.15 }}
        className="fixed z-[80] flex flex-col bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl overflow-hidden"
        style={mobile
          ? { left: 8, right: 8, top: 8, bottom: minimized ? 'auto' : 8, width: 'auto', height: minimized ? 'auto' : 'auto' }
          : pos
            ? { left: pos.x, top: pos.y, width: `min(${width}px, calc(100vw - 24px))`, height: minimized ? 'auto' : `min(${height}px, calc(100vh - 24px))` }
            : { right: 56, top: 12, width: `min(${width}px, calc(100vw - 72px))`, height: minimized ? 'auto' : `min(${height}px, calc(100vh - 24px))` }}
      >
        <div
          onPointerDown={onPointerDown}
          className="flex items-center gap-2 px-3 py-2 bg-slate-900 border-b border-slate-700 cursor-move select-none touch-none shrink-0"
        >
          {Icon && <Icon className={`w-4 h-4 ${ACCENT_TEXT[accent] || ACCENT_TEXT.slate}`} />}
          <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">{title}</span>
          <div className="flex-1" />
          <PanelSwitcher currentId={panelId} />
          <button type="button" onClick={() => setMinimized((v) => !v)} onPointerDown={(e) => e.stopPropagation()}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            data-tip={minimized ? 'Expand' : 'Minimize'}>
            <Minus className="w-4 h-4" />
          </button>
          <button type="button" onClick={onClose} onPointerDown={(e) => e.stopPropagation()}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            data-tip="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        {!minimized && (
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-3d">
            {children}
          </div>
        )}
      </motion.div>
    </Portal>
  );
};

export default AdminFloatShell;
