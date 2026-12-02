import { Clock } from 'lucide-react';

/**
 * QuickTimePicker — compact hour/minute/meridiem picker.
 *
 * `value` is minutes-of-day (0–1439) — canonical storage that both 12h and
 * 24h displays derive from. `format24` switches the hour list and hides the
 * AM/PM segment. Minutes come in 5-minute steps for speed.
 */
const QuickTimePicker = ({ value = 0, onChange, format24 = false, className = '' }) => {
  const mins = Math.min(1439, Math.max(0, Number(value) || 0));
  const h24 = Math.floor(mins / 60);
  const mm = Math.floor((mins % 60) / 5) * 5;
  const isPm = h24 >= 12;
  const h12 = h24 % 12 || 12;

  const sel = 'px-1.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 focus:border-primary-500 focus:outline-none';
  const emit = (h, m) => onChange(Math.min(1439, Math.max(0, h * 60 + m)));

  const hours = format24 ? Array.from({ length: 24 }, (_, i) => i) : Array.from({ length: 12 }, (_, i) => i + 1);
  const setHour = (h) => {
    if (format24) return emit(h, mm);
    // map 1-12 + meridiem back to 0-23
    const base = h % 12;
    emit(isPm ? base + 12 : base, mm);
  };

  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <Clock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
      <select value={format24 ? h24 : h12} onChange={(e) => setHour(parseInt(e.target.value, 10))} className={sel}>
        {hours.map((h) => <option key={h} value={h}>{format24 ? String(h).padStart(2, '0') : h}</option>)}
      </select>
      <span className="text-gray-400 text-xs">:</span>
      <select value={mm} onChange={(e) => emit(h24, parseInt(e.target.value, 10))} className={sel}>
        {Array.from({ length: 12 }, (_, i) => i * 5).map((m) => <option key={m} value={m}>{String(m).padStart(2, '0')}</option>)}
      </select>
      {!format24 && (
        <span className="inline-flex rounded-lg overflow-hidden border border-gray-200 dark:border-gray-600">
          {['AM', 'PM'].map((ap) => (
            <button
              key={ap} type="button"
              onClick={() => emit((h24 % 12) + (ap === 'PM' ? 12 : 0), mm)}
              className={`px-2 py-1.5 text-[10px] font-bold ${isPm === (ap === 'PM') ? 'bg-primary-600 text-white' : 'bg-white dark:bg-gray-700 text-gray-500'}`}
            >{ap}</button>
          ))}
        </span>
      )}
    </span>
  );
};

export default QuickTimePicker;
