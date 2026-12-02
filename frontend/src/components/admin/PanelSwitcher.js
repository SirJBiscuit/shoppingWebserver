import { useState, useEffect, useRef } from 'react';
import { LayoutGrid } from 'lucide-react';
import { ADMIN_PANELS, openPanel } from './panelRegistry';

const ACCENT_TEXT = {
  amber: 'text-amber-400', rose: 'text-rose-400', violet: 'text-violet-400',
  cyan: 'text-cyan-400', indigo: 'text-indigo-400', emerald: 'text-emerald-400',
  blue: 'text-blue-400',
};

/**
 * PanelSwitcher — the little grid button that lives in every admin float
 * panel's header. Opens a jump menu of all rail panels; picking one
 * dispatches its open event so the user can hop between tools without
 * closing the current window.
 */
const PanelSwitcher = ({ currentId, onJump }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);

  const jump = (panel) => {
    setOpen(false);
    if (panel.id === currentId) return;
    openPanel(panel.event);
    onJump?.(panel);
  };

  return (
    <div ref={ref} className="relative" onPointerDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10 transition"
        title="Jump to another admin panel"
      >
        <LayoutGrid className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div className="absolute right-0 top-7 z-[120] w-64 bg-gray-900 border border-white/10 rounded-xl shadow-2xl p-2">
          <p className="text-[10px] uppercase tracking-wider text-gray-500 px-1.5 pb-1.5">Admin panels</p>
          <div className="grid grid-cols-1 gap-0.5 max-h-72 overflow-y-auto">
            {ADMIN_PANELS.map((p) => {
              const Icon = p.icon;
              const isCurrent = p.id === currentId;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={isCurrent}
                  onClick={() => jump(p)}
                  className={`flex items-center gap-2 px-1.5 py-1.5 rounded-lg text-left transition ${
                    isCurrent ? 'bg-white/10 cursor-default' : 'hover:bg-white/5'
                  }`}
                  title={p.desc}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${ACCENT_TEXT[p.accent] || 'text-gray-400'}`} />
                  <span className={`text-[11px] truncate ${isCurrent ? 'text-white font-semibold' : 'text-gray-300'}`}>
                    {p.label}
                  </span>
                  {isCurrent && <span className="ml-auto text-[9px] text-gray-500 shrink-0">open</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default PanelSwitcher;
