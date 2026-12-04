import { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Minus, BarChart3, Users, ShieldCheck, Settings2, Sparkles, GraduationCap, BookOpen, Brain } from 'lucide-react';
import PanelSwitcher from './PanelSwitcher';
import { Portal } from '../../utils/autoPlacement';
import LearningAnalyticsPanel from './LearningAnalyticsPanel';

const VIEWS = [
  { id: 'digest', label: 'Digest', Icon: Sparkles },
  { id: 'adminmdl', label: 'AdminMDL', Icon: Brain },
  { id: 'guide', label: 'Guide', Icon: BookOpen },
  { id: 'analytics', label: 'Analytics', Icon: BarChart3 },
  { id: 'users', label: 'Users', Icon: Users },
  { id: 'cohort', label: 'Beta cohort', Icon: ShieldCheck },
  { id: 'training', label: 'Training', Icon: GraduationCap },
  { id: 'controls', label: 'Controls', Icon: Settings2 },
];

/**
 * LearningAnalyticsFloatPanel — usage-learning analytics as a floating,
 * draggable admin window opened from the admin rail. The title bar's
 * slide switcher flips between popup views:
 *   Analytics — stats, heatmap, funnel, widget usage, errors, timeline
 *   Users     — per-user rollup cards + learned profile + timeline
 *   Beta      — combined beta-tester cohort view + per-tester table
 *   Controls  — tracking switches, group/per-feature gates, sampling,
 *               retention, opt-out, audit log
 */
const LearningAnalyticsFloatPanel = ({ onClose }) => {
  const [pos, setPos] = useState(null);
  const [minimized, setMinimized] = useState(false);
  const [view, setView] = useState('digest');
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

  const active = VIEWS.find((v) => v.id === view) || VIEWS[0];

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
          <active.Icon className="w-4 h-4 text-cyan-400" />
          <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">Usage Learning</span>

          <div className="flex items-center bg-slate-800/80 rounded-full p-0.5 text-[10px] font-bold">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setView(v.id)}
                onPointerDown={(e) => e.stopPropagation()}
                className="relative px-3 py-1 rounded-full"
              >
                {view === v.id && (
                  <motion.span
                    layoutId="learning-float-view-pill"
                    className="absolute inset-0 bg-cyan-400 rounded-full"
                    transition={{ type: 'spring', damping: 26, stiffness: 320 }}
                  />
                )}
                <span className={`relative z-10 transition-colors ${view === v.id ? 'text-slate-900' : 'text-slate-400 hover:text-slate-200'}`}>
                  {v.label}
                </span>
              </button>
            ))}
          </div>

          <div className="flex-1" />
          <PanelSwitcher currentId="analytics" />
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
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -24 }}
                transition={{ duration: 0.15, ease: 'easeOut' }}
              >
                <LearningAnalyticsPanel compact view={view} />
              </motion.div>
            </AnimatePresence>
          </div>
        )}
      </motion.div>
    </Portal>
  );
};

export default LearningAnalyticsFloatPanel;
