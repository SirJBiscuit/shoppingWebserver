import { useState, useEffect, useCallback, useRef } from 'react';
import { getPreference, savePreference } from '../api/mdl';

const PREF_KEY = 'widget_order';

/**
 * useWidgetOrder — persistent per-user widget ordering.
 *
 * Order is stored in mdl_user_preferences as a JSON map of
 * { groupId: [widgetId, ...] }, so a user's arrangement survives
 * refreshes, logouts, and other devices. Mirrors to localStorage
 * for instant paint before the fetch lands.
 *
 * Usage:
 *   const { orderedIds, reorder } = useWidgetOrder();
 *   const order = orderedIds('dashboard-sidebar', ['a', 'b', 'c']);
 *   <Reorder.Group values={order} onReorder={(ids) => reorder('dashboard-sidebar', ids)}>
 */
const useWidgetOrder = () => {
  const [orderMap, setOrderMap] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  });
  const loaded = useRef(false);

  // Hydrate from the server on mount. Server writes are debounced, so a
  // remount can arrive BEFORE the last save landed — trusting the server
  // unconditionally used to revert the user's most recent drag (the
  // "widgets forgot their place" bug). Every persisted map now carries
  // _meta.savedAt; hydrate picks the newer side and pushes it back when
  // local wins, so an unflushed local change survives.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const raw = await getPreference(PREF_KEY);
        if (!alive) return;
        const parsed = raw ? JSON.parse(raw) : {};
        const server = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        let local = {};
        try {
          const l = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
          local = l && typeof l === 'object' && !Array.isArray(l) ? l : {};
        } catch { /* ignore */ }
        const serverT = server._meta?.savedAt || 0;
        const localT = local._meta?.savedAt || 0;
        const winner = serverT >= localT ? server : local;
        setOrderMap(winner);
        localStorage.setItem(PREF_KEY, JSON.stringify(winner));
        // Local was newer — the server missed a save; flush it back.
        if (localT > serverT) {
          savePreference(PREF_KEY, JSON.stringify(local)).catch(() => {});
        }
      } catch {
        // keep local mirror
      } finally {
        loaded.current = true;
      }
    })();
    return () => { alive = false; };
  }, []);

  const saveTimer = useRef(null);
  const persist = useCallback((map) => {
    const stamped = { ...map, _meta: { savedAt: Date.now() } };
    localStorage.setItem(PREF_KEY, JSON.stringify(stamped));
    // Reorder.Group fires onReorder on every position change while a drag
    // is in flight — debounce the network save so one drag = one write.
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      savePreference(PREF_KEY, JSON.stringify(stamped)).catch(() => {});
    }, 800);
    return stamped;
  }, []);

  // Merge a saved order with the defaults — saved ids first (in saved
  // order), then any default ids the save doesn't know about (new
  // widgets appended at the end), unknown saved ids dropped.
  // `universe` widens the filter set beyond defaultIds so widgets moved
  // in from another zone (cross-column drag) survive the merge instead
  // of being filtered out on the next render.
  const orderedIds = useCallback((groupId, defaultIds, universe = null) => {
    const saved = Array.isArray(orderMap[groupId]) ? orderMap[groupId] : null;
    if (!saved) return defaultIds;
    const known = universe || defaultIds;
    const merged = saved.filter((id) => known.includes(id));
    // A default id that's explicitly saved in a DIFFERENT group (user moved
    // it to the other column) stays there — don't re-append it here.
    const claimedElsewhere = (id) => Object.keys(orderMap).some((k) =>
      k !== groupId && k !== '_locks' && k !== '_meta'
      && Array.isArray(orderMap[k]) && orderMap[k].includes(id));
    defaultIds.forEach((id) => {
      if (!merged.includes(id) && !claimedElsewhere(id)) merged.push(id);
    });
    return merged;
  }, [orderMap]);

  const reorder = useCallback((groupId, ids) => {
    setOrderMap((prev) => {
      const next = { ...prev, [groupId]: ids };
      persist(next);
      return next;
    });
  }, [persist]);

  const resetOrder = useCallback((groupId) => {
    setOrderMap((prev) => {
      const next = { ...prev };
      delete next[groupId];
      persist(next);
      return next;
    });
  }, [persist]);

  // Whether the user has an explicit saved order for a group — the
  // widget-tuning unlock only auto-orders zones the user never arranged.
  const hasSavedOrder = useCallback((groupId) => Array.isArray(orderMap[groupId]), [orderMap]);

  // Widget locks live in the same pref under _locks: { widgetId: true }.
  // orderedIds skips it automatically — it's an object, not an array.
  const isLocked = useCallback((id) => orderMap._locks?.[id] === true, [orderMap]);

  const toggleLock = useCallback((id) => {
    setOrderMap((prev) => {
      const locks = { ...(prev._locks || {}) };
      if (locks[id]) delete locks[id]; else locks[id] = true;
      const next = { ...prev, _locks: locks };
      persist(next);
      return next;
    });
  }, [persist]);

  return { orderedIds, reorder, resetOrder, isLocked, toggleLock, hasSavedOrder };
};

export default useWidgetOrder;
