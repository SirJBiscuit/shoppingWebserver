import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Activity, X, Minus } from 'lucide-react';
import { Portal } from '../../utils/autoPlacement';
import LearningAnalyticsPanel from './LearningAnalyticsPanel';

/**
 * LearningAnalyticsFloatPanel — usage-learning analytics as a floating,
 * draggable admin window opened from the admin rail. Keeps admins on the
 * current page while they inspect funnels, widget usage, event timelines,
 * API-error correlations, tracking controls and exports.
 */
const LearningAnalyticsFloatPanel = ({ onClose }) => {
  const [pos, setPos] = useState(null);
  const [minimized, setMinimized] = useState(false);
  const drag = useRef(null);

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
        style={pos
          ? { left: pos.x, top: pos.y, width: 'min(1160px, calc(100vw - 24px))', height: minimized ? 'auto' : 'min(800px, calc(100vh - 24px))' }
          : { right: 56, top: 12, width: 'min(1160px, calc(100vw - 72px))', height: minimized ? 'auto' : 'min(800px, calc(100vh - 24px))' }}
      >
        <div
          onPointerDown={onPointerDown}
          className="flex items-center gap-2 px-3 py-2 bg-slate-900 border-b border-slate-700 cursor-move select-none touch-none shrink-0"
        >
          <Activity className="w-4 h-4 text-cyan-400" />
          <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">Usage Learning</span>
          <span className="text-[10px] text-slate-500 hidden sm:inline">drag to move · funnels · widgets · errors · controls · export</span>
          <div className="flex-1" />
          <button type="button" onClick={() => setMinimized((v) => !v)} onPointerDown={(e) => e.stopPropagation()}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800" title={minimized ? 'Expand' : 'Minimize'}>
            <Minus className="w-4 h-4" />
          </button>
          <button type="button" onClick={onClose} onPointerDown={(e) => e.stopPropagation()}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        {!minimized && (
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-3d p-4">
            <LearningAnalyticsPanel compact />
          </div>
        )}
      </motion.div>
    </Portal>
  );
};

export default LearningAnalyticsFloatPanel;
