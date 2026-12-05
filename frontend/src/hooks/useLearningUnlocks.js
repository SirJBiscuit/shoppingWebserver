import { useEffect, useState } from 'react';
import api from '../services/api';

/**
 * useUnlocks / useMyUsage — the client side of the "digestables do stuff"
 * system. Admin enables capability purposes in AdminMDL; these hooks let
 * any component read the flags (/learning/unlocks) and the user's own
 * aggregates (/learning/my-usage) that each unlock consumes.
 *
 * Both fetch once per session and share the result — identical to the
 * subs pattern in useWidgetSettings, minus persistence (flags can change
 * between sessions, so they refetch on reload by design).
 */
let cache = null;
let inflight = null;
const listeners = new Set();

const load = () => {
  if (cache) return Promise.resolve(cache);
  if (inflight) return inflight;
  inflight = Promise.all([
    api.get('/learning/unlocks').then((r) => r.data?.enabled || {}).catch(() => ({})),
    api.get('/learning/my-usage').then((r) => r.data || {}).catch(() => ({})),
  ]).then(([enabled, usage]) => {
    cache = { enabled, usage };
    listeners.forEach((fn) => { fn(cache); });
    return cache;
  }).finally(() => { inflight = null; });
  return inflight;
};

const useShared = () => {
  const [state, setState] = useState(cache || { enabled: {}, usage: null });
  useEffect(() => {
    listeners.add(setState);
    load();
    return () => listeners.delete(setState);
  }, []);
  return state;
};

/** Enabled unlock flags — { 'widget-tuning': true, ... } */
export const useUnlocks = () => useShared().enabled;

/** The user's own aggregates — null until loaded. */
export const useMyUsage = () => useShared().usage;
