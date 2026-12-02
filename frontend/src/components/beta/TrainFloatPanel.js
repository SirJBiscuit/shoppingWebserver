import { useRef, useState, useCallback } from 'react';
import { Brain, X } from 'lucide-react';
import AbTrainer from './AbTrainer';

// Standalone MDL-train window for beta testers — same A/B trainer as the
// Beta Viewer "Help MDL" tab, popped into its own float so it's one click
// away (its own stack button) instead of buried in a tab.
const TrainFloatPanel = ({ abPair, abPicked, pickAb, onClose, floatSide = 'right' }) => {
  const [pos, setPos] = useState(null); // {x, y} once dragged
  const dragRef = useRef(null);

  const onHeaderDown = useCallback((e) => {
    if (e.target.closest('button')) return;
    const el = e.currentTarget.parentElement;
    const rect = el.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    const move = (ev) => setPos({
      x: Math.max(8, Math.min(window.innerWidth - rect.width - 8, ev.clientX - dragRef.current.dx)),
      y: Math.max(8, Math.min(window.innerHeight - 80, ev.clientY - dragRef.current.dy)),
    });
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }, []);

  return (
    <div
      className="fixed z-[55] w-[300px] max-w-[92vw] flex flex-col rounded-2xl border border-violet-500/40 bg-slate-900/95 backdrop-blur shadow-2xl overflow-hidden"
      style={pos
        ? { left: pos.x, top: pos.y }
        : { [floatSide === 'left' ? 'left' : 'right']: '80px', bottom: 'calc(120px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div
        onMouseDown={onHeaderDown}
        className="flex items-center gap-2 px-3 py-2.5 bg-gradient-to-r from-violet-600/30 to-fuchsia-600/20 border-b border-violet-500/30 cursor-move select-none"
      >
        <Brain className="w-4 h-4 text-violet-300" />
        <span className="text-xs font-bold text-violet-200 flex-1">Help train MDL</span>
        <span className="text-[10px] text-violet-300/70 hidden sm:inline">earn points per pick</span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded text-violet-300/70 hover:text-white hover:bg-white/10 transition"
          title="Close trainer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <AbTrainer abPair={abPair} abPicked={abPicked} pickAb={pickAb} compact />
    </div>
  );
};

export default TrainFloatPanel;
