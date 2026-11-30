import { useState, useEffect, useRef, useCallback } from 'react';

// Drag-to-position for the fixed viewer panels. Modes:
//   'right' | 'left' — docked full-height to a screen edge (default 'right')
//   'free'          — floating window at {x, y}
// Persisted to localStorage under `storageKey`.
//
// `dockOnly` restricts the panel to edge docking — used for beta testers so
// they can reorganize but can't leave the panel floating anywhere (admins get
// free placement). Double-click the handle to reset to the right dock.
export const useViewerDock = (storageKey, { dockOnly = false } = {}) => {
  const [pos, setPos] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved && (saved.mode === 'right' || saved.mode === 'left' ||
          (saved.mode === 'free' && Number.isFinite(saved.x) && Number.isFinite(saved.y) && !dockOnly))) {
        return saved;
      }
    } catch { /* corrupt/legacy value */ }
    return { mode: 'right' };
  });
  const [dragging, setDragging] = useState(false);
  const drag = useRef(null);

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(pos)); } catch { /* private mode */ }
  }, [pos, storageKey]);

  // Attach to the header strip — ignores presses on buttons so clicks still work.
  const onPointerDown = useCallback((e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target.closest('button, input, a, [role="button"], [data-no-drag]')) return;
    const panel = e.currentTarget.closest('[data-dock-panel]');
    if (!panel) return;
    const r = panel.getBoundingClientRect();
    drag.current = { offX: e.clientX - r.left, offY: e.clientY - r.top, w: r.width };
    setDragging(true);
    e.preventDefault();
  }, []);

  useEffect(() => {
    if (!dragging) return;
    const move = (e) => {
      const d = drag.current;
      if (!d) return;
      const x = Math.max(0, Math.min(window.innerWidth - d.w, e.clientX - d.offX));
      const y = Math.max(0, Math.min(window.innerHeight - 80, e.clientY - d.offY));
      setPos({ mode: 'free', x, y });
    };
    const up = (e) => {
      const d = drag.current;
      drag.current = null;
      setDragging(false);
      if (!d) return;
      const SNAP = 60;
      const x = Math.max(0, Math.min(window.innerWidth - d.w, e.clientX - d.offX));
      if (dockOnly) {
        // testers: always snap-dock to the nearest edge
        setPos({ mode: x + d.w / 2 < window.innerWidth / 2 ? 'left' : 'right' });
      } else if (x <= SNAP) setPos({ mode: 'left' });
      else if (x + d.w >= window.innerWidth - SNAP) setPos({ mode: 'right' });
      // else: free — move() already wrote the position
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [dragging, dockOnly]);

  const reset = useCallback(() => setPos({ mode: 'right' }), []);

  // Panel class + inline style for the current mode.
  const panelClass = pos.mode === 'left'
    ? 'fixed top-0 left-0 bottom-0 z-[70] w-96 max-w-full border-r'
    : pos.mode === 'free'
      ? 'fixed z-[70] w-96 max-w-full rounded-2xl border overflow-hidden'
      : 'fixed top-0 right-0 bottom-0 z-[70] w-96 max-w-full border-l';
  const panelStyle = pos.mode === 'free'
    ? {
      // clamp inside the viewport — a stored position can outlive a resize
      left: Math.min(pos.x, Math.max(0, window.innerWidth - 200)),
      top: Math.min(pos.y, Math.max(0, window.innerHeight - 100)),
      height: '85vh',
    }
    : undefined;

  return { pos, dragging, onPointerDown, reset, panelClass, panelStyle };
};
