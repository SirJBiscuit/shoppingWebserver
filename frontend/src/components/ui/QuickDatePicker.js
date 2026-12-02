import { useState, useRef, useEffect, useMemo } from 'react';
import { CalendarDays, ClipboardPaste } from 'lucide-react';

const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Accepts "2025-01-05", "01/05/2025", "1-5-25" etc → "2025-01-05" or null.
const parseLoose = (text) => {
  const iso = text.match(/\d{4}-\d{1,2}-\d{1,2}/);
  if (iso) { const [y, m, d] = iso[0].split('-'); return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; }
  const us = text.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
  if (!us) return null;
  const y = us[3].length === 2 ? `20${us[3]}` : us[3];
  return `${y}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
};

/**
 * Compact date input: native typing/paste + a quick-day grid (last 14 days)
 * + a paste-from-clipboard button. Emits "YYYY-MM-DD" strings.
 */
export default function QuickDatePicker({ value, onChange, className = '' }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown); };
  }, [open]);

  const days = useMemo(() => {
    const out = [];
    for (let i = 0; i < 14; i += 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      out.push({
        iso: toISO(d),
        top: i === 0 ? 'Today' : i === 1 ? 'Yday' : d.toLocaleDateString(undefined, { weekday: 'short' }),
        sub: `${d.getMonth() + 1}/${d.getDate()}`,
      });
    }
    return out;
  }, []);

  const paste = async () => {
    try {
      const iso = parseLoose(await navigator.clipboard.readText());
      if (iso && !Number.isNaN(Date.parse(iso))) onChange(iso);
    } catch { /* clipboard permission denied — the input still accepts typed/pasted dates */ }
  };

  const btn = 'p-1 rounded-md text-gray-400 hover:text-primary-500 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shrink-0';

  return (
    <div ref={wrapRef} className={`relative flex items-center gap-0.5 ${className}`}>
      <input
        type="date"
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 min-w-0 px-1.5 py-1 text-[11px] rounded-md border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200"
      />
      <button type="button" onClick={() => setOpen((o) => !o)} title="Pick a recent day" className={btn}><CalendarDays className="w-3.5 h-3.5" /></button>
      <button type="button" onClick={paste} title="Paste date from clipboard" className={btn}><ClipboardPaste className="w-3.5 h-3.5" /></button>
      {open && (
        <div className="absolute left-0 top-8 z-[95] w-52 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-2xl p-1.5 grid grid-cols-4 gap-1">
          {days.map((d) => (
            <button
              type="button"
              key={d.iso}
              onClick={() => { onChange(d.iso); setOpen(false); }}
              className={`flex flex-col items-center py-1 rounded-lg text-[10px] leading-tight transition-colors ${d.iso === value ? 'bg-primary-600 text-white' : 'text-gray-600 dark:text-gray-300 hover:bg-primary-50 dark:hover:bg-primary-900/30'}`}
            >
              <span className="font-semibold">{d.top}</span>
              <span className={d.iso === value ? 'text-white/80' : 'text-gray-400'}>{d.sub}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
