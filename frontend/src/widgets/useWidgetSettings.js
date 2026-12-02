import { useState, useEffect, useCallback } from 'react';
import { getPreference, savePreference } from '../api/mdl';
import { widgetById } from './widgetSchema';

/**
 * useWidgetSettings — generic per-widget, per-user settings store.
 *
 * Any widget declaring a `settings` schema in widgetSchema gets a gear in
 * the standard chrome for free; the widget itself reads values through this
 * hook. Values persist to mdl_user_preferences (`widget_settings_<id>`) and
 * mirror to localStorage so they paint instantly on reload.
 *
 *   const settings = useWidgetSettings('world-time');
 *   settings.friendZone  // schema default if the user never changed it
 */
// Every consumer of the same widgetId shares writes — a WidgetSettingsButton
// gear and the widget body stay in sync and never clobber each other's keys.
const subs = new Map(); // widgetId -> Set<setValues>
const subsFor = (id) => {
  let s = subs.get(id);
  if (!s) { s = new Set(); subs.set(id, s); }
  return s;
};

const useWidgetSettings = (widgetId) => {
  const prefKey = `widget_settings_${widgetId}`;
  const defaults = Object.fromEntries(
    (widgetById(widgetId)?.settings || []).map((s) => [s.key, s.default])
  );
  const [values, setValues] = useState(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(prefKey) || '{}') };
    } catch {
      return defaults;
    }
  });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const raw = await getPreference(prefKey);
        if (!alive) return;
        const saved = raw ? JSON.parse(raw) : {};
        // Local mirror was written last locally — keep its keys over a stale
        // server response, then push the merged state to every consumer.
        let local = {};
        try { local = JSON.parse(localStorage.getItem(prefKey) || '{}'); } catch { /* corrupt mirror */ }
        const merged = { ...defaults, ...saved, ...local };
        localStorage.setItem(prefKey, JSON.stringify(merged));
        subsFor(widgetId).forEach((fn) => { fn(merged); });
      } catch { /* keep local mirror */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetId]);

  useEffect(() => {
    const s = subsFor(widgetId);
    s.add(setValues);
    return () => s.delete(setValues);
  }, [widgetId]);

  const setSetting = useCallback((key, value) => {
    // Merge the changed key onto the freshest stored snapshot — never write
    // this instance's stale view of keys another consumer owns.
    const dflts = Object.fromEntries((widgetById(widgetId)?.settings || []).map((s) => [s.key, s.default]));
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(prefKey) || '{}'); } catch { /* private mode */ }
    const next = { ...dflts, ...stored, [key]: value };
    try { localStorage.setItem(prefKey, JSON.stringify(next)); } catch { /* private mode */ }
    savePreference(prefKey, JSON.stringify(next)).catch(() => {});
    subsFor(widgetId).forEach((fn) => { fn(next); });
  }, [prefKey, widgetId]);

  const reset = useCallback(() => {
    const dflts = Object.fromEntries((widgetById(widgetId)?.settings || []).map((s) => [s.key, s.default]));
    try { localStorage.removeItem(prefKey); } catch { /* private mode */ }
    savePreference(prefKey, JSON.stringify({})).catch(() => {});
    subsFor(widgetId).forEach((fn) => { fn(dflts); });
  }, [prefKey, widgetId]);

  return { values, setSetting, reset, schema: widgetById(widgetId)?.settings || [] };
};

export default useWidgetSettings;
