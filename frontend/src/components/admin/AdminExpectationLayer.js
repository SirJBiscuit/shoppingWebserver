import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HelpCircle, X, Send } from 'lucide-react';
import api from '../../services/api';
import { Portal } from '../../utils/autoPlacement';

const DEAD_CLICK_WINDOW_MS = 2500;
const DEAD_CLICK_COUNT = 3;
const INTERACTIVE = 'button, a, [role="button"], input, select, textarea, label, [contenteditable], [data-ok-click]';

const isAdminUser = () => {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return !!(u && (u.is_admin || u.isAdmin));
  } catch { return false; }
};

// Short human-readable fingerprint of the clicked element.
const elementLabel = (el) => {
  const tag = el.tagName.toLowerCase();
  const text = (el.innerText || '').trim().slice(0, 40);
  const id = el.id ? `#${el.id}` : '';
  const cls = typeof el.className === 'string' ? `.${el.className.split(' ').filter(Boolean)[0] || ''}` : '';
  return `${tag}${id}${cls}${text ? ` "${text}"` : ''}`.slice(0, 120);
};

const elementKey = (el) => {
  const path = [];
  let n = el;
  while (n && n !== document.body && path.length < 4) {
    path.unshift(n.id ? `#${n.id}` : n.tagName.toLowerCase());
    n = n.parentElement;
  }
  return path.join('>') + (el.innerText ? `|${el.innerText.trim().slice(0, 30)}` : '');
};

/**
 * AdminExpectationLayer — dead-click expectation capture for admins.
 * Clicking the same non-interactive spot 3x in quick succession is a
 * strong "I expected something here" signal: the layer records a pending
 * admin_expectation (surfaced in the learning panel's AdminMDL view) and
 * pops a compact card asking the admin what they expected on the spot.
 * Each element key only asks once per session.
 */
const AdminExpectationLayer = () => {
  const [pending, setPending] = useState(null); // {id, prompt, element}
  const [answer, setAnswer] = useState('');
  const clicks = useRef(new Map());   // elementKey -> timestamps[]
  const asked = useRef(new Set());    // elementKeys already asked this session

  useEffect(() => {
    if (!isAdminUser()) return undefined;
    const onClick = (e) => {
      // Ignore clicks inside our own prompt card and on anything interactive.
      if (e.target.closest('[data-expectation-layer]') || e.target.closest(INTERACTIVE)) return;
      const key = elementKey(e.target);
      if (asked.current.has(key)) return;
      const now = Date.now();
      const times = (clicks.current.get(key) || []).filter((t) => now - t < DEAD_CLICK_WINDOW_MS);
      times.push(now);
      clicks.current.set(key, times);
      if (times.length < DEAD_CLICK_COUNT) return;
      asked.current.add(key);
      clicks.current.delete(key);
      const element = elementLabel(e.target);
      api.post('/learning/admin/expectations', {
        context: { element, x: Math.round(e.clientX), y: Math.round(e.clientY), path: window.location.pathname },
      }).then((r) => {
        const exp = r.data;
        if (exp?.id) setPending({ id: exp.id, prompt: exp.prompt, element });
      }).catch(() => {});
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  const respond = async (status) => {
    if (!pending) return;
    await api.patch(`/learning/admin/expectations/${pending.id}`, { status, answer: answer.trim() }).catch(() => {});
    setPending(null);
    setAnswer('');
  };

  return (
    <Portal>
      <AnimatePresence>
        {pending && (
          <motion.div
            data-expectation-layer
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={{ type: 'spring', damping: 24, stiffness: 340 }}
            className="fixed bottom-4 right-4 z-[90] w-72 rounded-2xl border border-amber-300/60 dark:border-amber-700/60 bg-white dark:bg-gray-800 shadow-2xl p-3"
          >
            <div className="flex items-start gap-2">
              <HelpCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-bold text-gray-800 dark:text-gray-100">What did you expect here?</div>
                <div className="text-[10px] text-gray-400 truncate mt-0.5">{pending.element}</div>
              </div>
              <button type="button" onClick={() => respond('dismissed')} className="p-1 text-gray-400 hover:text-gray-600" title="Dismiss">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex gap-1.5 mt-2">
              <input
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && answer.trim() && respond('answered')}
                placeholder="I expected it to…"
                className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 placeholder-gray-400"
              />
              <button type="button" onClick={() => respond('answered')} disabled={!answer.trim()}
                className="px-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-40" title="Send">
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="text-[9px] text-gray-400 mt-1.5">Logged to AdminMDL → Expectations for review.</div>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );
};

export default AdminExpectationLayer;
