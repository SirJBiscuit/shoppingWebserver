import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';
import { Portal } from '../utils/autoPlacement';

/**
 * TooltipLayer — app-wide rich tooltip engine. Mount once; any element
 * can opt in with attributes (no wrapper component needed):
 *
 *   data-tip="Title"                  main label (required to trigger)
 *   data-tip-desc="What it does…"     secondary description line
 *   data-tip-hint="Drag to move"      small italic hint line
 *   data-tip-kbd="Ctrl+K"             keyboard shortcut chip
 *   data-tip-side="top|bottom|left|right"  forced placement (default: auto)
 *   data-tip-accent="amber"           accent color for the title bar
 *   data-tip-admin                    marks an admin-only control (shield chip)
 *
 * Swap `title=` for `data-tip` so the native tooltip doesn't double up.
 * The layer shows after a short hover delay and follows pointer-leave
 * instantly — no focus/scroll traps.
 */
const ACCENTS = {
  amber:   'bg-amber-500',
  blue:    'bg-blue-500',
  cyan:    'bg-cyan-500',
  emerald: 'bg-emerald-500',
  indigo:  'bg-indigo-500',
  violet:  'bg-violet-500',
  rose:    'bg-rose-500',
  slate:   'bg-slate-500',
};
const ACCENT_TEXT = {
  amber: 'text-amber-300', blue: 'text-blue-300', cyan: 'text-cyan-300',
  emerald: 'text-emerald-300', indigo: 'text-indigo-300', violet: 'text-violet-300',
  rose: 'text-rose-300', slate: 'text-slate-300',
};
const SHOW_DELAY = 280;
const GAP = 10;
const TIP_W = 260;

const pickSide = (rect, forced) => {
  if (forced) return forced;
  const vw = window.innerWidth, vh = window.innerHeight;
  if (rect.left > vw * 0.6) return 'left';            // element on right → tip left
  if (rect.right < vw * 0.4) return 'right';          // element on left → tip right
  return rect.top > vh * 0.5 ? 'top' : 'bottom';      // vertical otherwise
};

const place = (rect, side) => {
  switch (side) {
    case 'left':   return { x: rect.left - TIP_W - GAP, y: rect.top + rect.height / 2, t: 'translateY(-50%)' };
    case 'right':  return { x: rect.right + GAP, y: rect.top + rect.height / 2, t: 'translateY(-50%)' };
    case 'top':    return { x: rect.left + rect.width / 2 - TIP_W / 2, y: rect.top - GAP, t: 'translateY(-100%)' };
    default:       return { x: rect.left + rect.width / 2 - TIP_W / 2, y: rect.bottom + GAP, t: 'none' };
  }
};

const TooltipLayer = () => {
  const [tip, setTip] = useState(null); // {x,y,t,side,title,desc,hint,kbd,accent,admin}
  const hoverEl = useRef(null);
  const timer = useRef(null);

  useEffect(() => {
    const cancel = () => { clearTimeout(timer.current); timer.current = null; };
    const show = (el) => {
      const rect = el.getBoundingClientRect();
      const side = pickSide(rect, el.getAttribute('data-tip-side'));
      const p = place(rect, side);
      const x = Math.min(Math.max(8, p.x), window.innerWidth - TIP_W - 8);
      const y = Math.min(Math.max(8, p.y), window.innerHeight - 8);
      setTip({
        x, y, t: p.t, side,
        title: el.getAttribute('data-tip') || '',
        desc: el.getAttribute('data-tip-desc') || '',
        hint: el.getAttribute('data-tip-hint') || '',
        kbd: el.getAttribute('data-tip-kbd') || '',
        accent: el.getAttribute('data-tip-accent') || 'slate',
        admin: el.hasAttribute('data-tip-admin'),
      });
    };
    const onOver = (e) => {
      const el = e.target.closest?.('[data-tip]');
      if (el === hoverEl.current) return;
      hoverEl.current = el;
      cancel();
      if (!el) { setTip(null); return; }
      timer.current = setTimeout(() => show(el), SHOW_DELAY);
    };
    const onOut = (e) => {
      const el = e.target.closest?.('[data-tip]');
      if (!el) return;
      if (e.relatedTarget && el.contains(e.relatedTarget)) return; // moving inside
      hoverEl.current = null;
      cancel();
      setTip(null);
    };
    const onDown = () => { cancel(); setTip(null); hoverEl.current = null; };
    document.addEventListener('mouseover', onOver, true);
    document.addEventListener('mouseout', onOut, true);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('blur', onDown);
    return () => {
      document.removeEventListener('mouseover', onOver, true);
      document.removeEventListener('mouseout', onOut, true);
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('blur', onDown);
      cancel();
    };
  }, []);

  return (
    <Portal>
      <AnimatePresence>
        {tip && (
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.12 }}
            className="fixed z-[200] pointer-events-none"
            style={{ left: tip.x, top: tip.y, transform: tip.t, width: TIP_W }}
          >
            <div className="bg-slate-900/95 backdrop-blur border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
              <div className={`h-0.5 ${ACCENTS[tip.accent] || ACCENTS.slate}`} />
              <div className="px-3 py-2">
                <div className="flex items-center gap-1.5">
                  {tip.admin && <ShieldCheck className="w-3.5 h-3.5 text-indigo-400 shrink-0" />}
                  <span className={`text-xs font-bold ${ACCENT_TEXT[tip.accent] || ACCENT_TEXT.slate}`}>{tip.title}</span>
                  {tip.kbd && (
                    <kbd className="ml-auto text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-slate-300">{tip.kbd}</kbd>
                  )}
                </div>
                {tip.desc && <p className="mt-1 text-[11px] leading-snug text-slate-300">{tip.desc}</p>}
                {tip.hint && <p className="mt-1 text-[10px] italic text-slate-500">{tip.hint}</p>}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );
};

export default TooltipLayer;
