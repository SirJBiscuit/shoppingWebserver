import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../../services/api';

const ATTR = 'data-live-shift';

/**
 * LiveLayoutShifts — applies the admin's graduated ("live") layout variant
 * to every signed-in user's DOM. Fetches /api/zones/live for the current
 * path and translates the snapshotted selectors. A MutationObserver +
 * light interval re-apply after re-renders or when an admin preview
 * stomps the transform; cleanup removes every shift on route change.
 * Non-destructive: translate-only, no layout mutation.
 */
const LiveLayoutShifts = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    let dead = false;
    let observer = null;
    let raf = null;
    let interval = null;
    let shifts = [];

    const clear = () => document.querySelectorAll(`[${ATTR}]`).forEach((el) => {
      el.style.transform = '';
      el.removeAttribute(ATTR);
    });

    const apply = () => {
      shifts.forEach((s) => {
        try {
          const want = `translate(${s.dx}px, ${s.dy}px)`;
          document.querySelectorAll(s.selector).forEach((el) => {
            if (el.getAttribute(ATTR) !== `${s.dx},${s.dy}` || el.style.transform !== want) {
              el.style.transform = want;
              el.setAttribute(ATTR, `${s.dx},${s.dy}`);
            }
          });
        } catch { /* stale selector — variant outlived the element */ }
      });
    };

    api.get('/zones/live', { params: { page_path: pathname } }).then(({ data }) => {
      if (dead) return;
      shifts = (data?.variants || []).flatMap((v) => v.snapshot || []);
      if (!shifts.length) return;
      apply();
      observer = new MutationObserver(() => {
        if (raf) return; // collapse mutation bursts into one rAF apply
        raf = requestAnimationFrame(() => { raf = null; apply(); });
      });
      observer.observe(document.body, { childList: true, subtree: true });
      interval = setInterval(apply, 3000); // self-heal after preview stomps
    }).catch(() => {});

    return () => {
      dead = true;
      observer?.disconnect();
      if (interval) clearInterval(interval);
      if (raf) cancelAnimationFrame(raf);
      clear();
    };
  }, [pathname]);

  return null;
};

export default LiveLayoutShifts;
