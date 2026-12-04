import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Ban } from 'lucide-react';
import api from '../../services/api';
import { Portal } from '../../utils/autoPlacement';

const isAdminUser = () => {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return !!(u && (u.is_admin || u.isAdmin));
  } catch { return false; }
};

const STYLE_ID = 'disabled-element-guard-style';
const SHAKE = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-5px)' },
  { transform: 'translateX(5px)' },
  { transform: 'translateX(-4px)' },
  { transform: 'translateX(3px)' },
  { transform: 'translateX(0)' },
];

/**
 * DisabledElementGuard — enforces admin-disabled elements for all users.
 * Polls /element-controls/disabled, tags matching DOM nodes with
 * data-admin-disabled (MutationObserver keeps tags fresh as React re-renders),
 * greys them out, and intercepts click attempts: red shake + "disabled by
 * admin" notice. Admins see the grey-out but aren't blocked — they manage
 * disabled elements from the inspector drawer.
 */
const DisabledElementGuard = () => {
  const [notice, setNotice] = useState(null); // {label, reason}
  const disabled = useRef([]);              // [{id, selector, label, reason}]
  const tagged = useRef(new Set());         // elements currently tagged
  const noticeTimer = useRef(null);

  const apply = () => {
    const matched = new Set();
    for (const row of disabled.current) {
      try {
        document.querySelectorAll(row.selector).forEach((el) => {
          el.setAttribute('data-admin-disabled', row.id);
          matched.add(el);
        });
      } catch { /* invalid/stale selector — skip */ }
    }
    for (const el of tagged.current) {
      if (!matched.has(el)) el.removeAttribute('data-admin-disabled');
    }
    tagged.current = matched;
  };

  const load = () => {
    if (!localStorage.getItem('token')) return;
    api.get('/element-controls/disabled')
      .then((r) => { disabled.current = r.data?.elements || []; apply(); })
      .catch(() => {});
  };

  useEffect(() => {
    // Visual style — greyed out, forbidden cursor. Pointer-events stays on so
    // the click still lands on the element and the capture listener can
    // intercept it with the shake (rather than falling through to whatever
    // sits behind).
    if (!document.getElementById(STYLE_ID)) {
      const s = document.createElement('style');
      s.id = STYLE_ID;
      s.textContent = `[data-admin-disabled]{opacity:.45!important;filter:grayscale(.55)!important;cursor:not-allowed!important}`;
      document.head.appendChild(s);
    }
    load();
    const poll = setInterval(load, 60000);
    const refresh = () => load();
    window.addEventListener('element-controls:refresh', refresh);

    const obs = new MutationObserver(() => {
      if (apply._t) return;
      apply._t = setTimeout(() => { apply._t = null; apply(); }, 250);
    });
    obs.observe(document.body, { childList: true, subtree: true });

    const blocked = (e) => {
      const el = e.target?.closest?.('[data-admin-disabled]');
      if (!el) return;
      if (isAdminUser()) return; // admins see the grey-out but stay unblocked
      e.preventDefault();
      e.stopImmediatePropagation();
      try { el.animate(SHAKE, { duration: 320, easing: 'ease-in-out' }); } catch { /* animate unsupported */ }
      const row = disabled.current.find((d) => el.getAttribute('data-admin-disabled') === String(d.id));
      setNotice({ label: row?.label || 'This element', reason: row?.reason });
      clearTimeout(noticeTimer.current);
      noticeTimer.current = setTimeout(() => setNotice(null), 2600);
    };
    document.addEventListener('click', blocked, true);
    document.addEventListener('pointerdown', blocked, true);

    return () => {
      clearInterval(poll);
      window.removeEventListener('element-controls:refresh', refresh);
      obs.disconnect();
      document.removeEventListener('click', blocked, true);
      document.removeEventListener('pointerdown', blocked, true);
      clearTimeout(noticeTimer.current);
      for (const el of tagged.current) el.removeAttribute('data-admin-disabled');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Portal>
      <AnimatePresence>
        {notice && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            transition={{ type: 'spring', damping: 24, stiffness: 380 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[95] flex items-center gap-2 rounded-full bg-red-600 text-white px-4 py-2 shadow-2xl"
          >
            <Ban className="w-4 h-4 shrink-0" />
            <span className="text-xs font-semibold truncate max-w-[260px]">
              {notice.label} is temporarily disabled by admin{notice.reason ? ` — ${notice.reason}` : ''}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );
};

export default DisabledElementGuard;
