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
        setValues({ ...defaults, ...saved });
        localStorage.setItem(prefKey, JSON.stringify(saved));
      } catch { /* keep local mirror */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetId]);

  const setSetting = useCallback((key, value) => {
    setValues((cur) => {
      const next = { ...cur, [key]: value };
      try { localStorage.setItem(prefKey, JSON.stringify(next)); } catch { /* private mode */ }
      savePreference(prefKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, [prefKey]);

  const reset = useCallback(() => {
    try { localStorage.removeItem(prefKey); } catch { /* private mode */ }
    savePreference(prefKey, JSON.stringify({})).catch(() => {});
    setValues(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefKey]);

  return { values, setSetting, reset, schema: widgetById(widgetId)?.settings || [] };
};

export default useWidgetSettings;
