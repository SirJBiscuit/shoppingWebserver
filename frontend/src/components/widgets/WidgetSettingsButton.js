import { useEffect, useRef, useState } from 'react';
import { Settings2, RotateCcw } from 'lucide-react';
import useWidgetSettings from '../../widgets/useWidgetSettings';
import QuickTimePicker from '../ui/QuickTimePicker';
import { trackWidget } from '../../services/learning';

// time fields store minutes-of-day; legacy saves were plain hours (0-23)
const toMins = (v, dfltH = 0) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return dfltH * 60;
  return n <= 24 ? n * 60 : Math.min(1439, n);
};

/**
 * WidgetSettingsButton — the standard per-widget settings gear.
 *
 * Rendered next to the hide button in the shared widget chrome whenever a
 * widget declares a `settings` schema in widgetSchema. The popover renders
 * the schema generically (text / number / select / toggle) and persists
 * through useWidgetSettings — the widget itself never touches prefs code.
 */
const WidgetSettingsButton = ({ widgetId, fields = null, buttonClass = '' }) => {
  const [open, setOpen] = useState(false);
  const { values, setSetting, reset, schema } = useWidgetSettings(widgetId);
  const shown = fields ? schema.filter((s) => fields.includes(s.key)) : schema;
  const wrapRef = useRef(null);

  // click-outside + ESC close
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!shown.length) return null;

  const save = (key, value) => {
    setSetting(key, value);
    trackWidget(widgetId, 'settings.save', { key });
  };

  const field = (s) => {
    const common = 'w-full px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 focus:border-primary-500 focus:outline-none';
    if (s.type === 'select') {
      return (
        <select value={values[s.key] ?? s.default} onChange={(e) => save(s.key, e.target.value)} className={common}>
          {(s.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
    }
    if (s.type === 'number') {
      return (
        <input
          type="number" min={s.min} max={s.max}
          value={values[s.key] ?? s.default}
          onChange={(e) => save(s.key, Math.max(s.min ?? 0, Math.min(s.max ?? 99, parseInt(e.target.value, 10) || 0)))}
          className={common}
        />
      );
    }
    if (s.type === 'time') {
      return (
        <QuickTimePicker
          value={toMins(values[s.key], s.default)}
          onChange={(m) => save(s.key, m)}
          format24={values.format === '24h'}
        />
      );
    }
    if (s.type === 'toggle') {
      return (
        <input
          type="checkbox" checked={values[s.key] ?? s.default}
          onChange={(e) => save(s.key, e.target.checked)}
          className="accent-primary-600"
        />
      );
    }
    return (
      <input
        type="text" value={values[s.key] ?? s.default}
        onChange={(e) => save(s.key, e.target.value)}
        className={common}
      />
    );
  };

  return (
    <div ref={wrapRef} className="relative" data-no-drag>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); trackWidget(widgetId, 'settings.open', { fields: shown.map((s) => s.key) }); setOpen((o) => !o); }}
        title="Widget settings"
        className={`p-1 rounded-md transition-colors ${open ? 'text-primary-500 bg-primary-50 dark:bg-primary-900/30' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'} ${buttonClass}`}
      >
        <Settings2 className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div className="absolute right-0 top-7 z-[80] w-56 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-2xl p-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">Widget settings</div>
          <div className="space-y-2">
            {shown.map((s) => (
              <label key={s.key} className="block">
                <span className="block text-[11px] text-gray-500 dark:text-gray-400 mb-0.5">{s.label}</span>
                {field(s)}
              </label>
            ))}
          </div>
          <div className="mt-3 flex gap-1.5">
            <button
              type="button"
              onClick={reset}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex-1 py-1.5 rounded-lg text-[11px] font-semibold bg-primary-600 text-white hover:bg-primary-500 transition-colors"
            >Done</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default WidgetSettingsButton;
