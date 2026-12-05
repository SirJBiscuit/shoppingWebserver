import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe2, Moon, Sun, Sunrise, Sunset, AlarmClock, AlarmClockOff, Users, Pencil, X, ChevronUp, ChevronDown, Plus } from 'lucide-react';
import useWidgetSettings from '../../widgets/useWidgetSettings';
import { widgetById } from '../../widgets/widgetSchema';
import WidgetSettingsButton from './WidgetSettingsButton';
import QuickTimePicker from '../ui/QuickTimePicker';
import QuickDatePicker from '../ui/QuickDatePicker';
import { fetchSummary, activeWindowFromHours, trackWidget } from '../../services/learning';
import { useUnlocks } from '../../hooks/useLearningUnlocks';

// Reuse the friend timezone list from the schema for the profile editor.
const TZ_OPTIONS = widgetById('world-time')?.settings.find((s) => s.key === 'friendZone')?.options || [];

// Phase of day → icon + card tint. 4 phases read at a glance.
const phaseOf = (h) =>
  h >= 5 && h < 7 ? { icon: Sunrise, tint: 'from-amber-400/15', label: 'sunrise' }
    : h >= 7 && h < 19 ? { icon: Sun, tint: 'from-sky-400/15', label: 'day' }
    : h >= 19 && h < 21 ? { icon: Sunset, tint: 'from-orange-400/15', label: 'sunset' }
    : { icon: Moon, tint: 'from-indigo-500/15', label: 'night' };

const parts = (zone, date, opts) =>
  new Intl.DateTimeFormat('en-US', { timeZone: zone, ...opts }).formatToParts(date);
const part = (ps, k) => ps.find((p) => p.type === k)?.value;

// Minutes into the zone's local day — the basis for all the math below.
const minsOfDay = (zone, date) => {
  const ps = parts(zone, date, { hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
  return ((parseInt(part(ps, 'hour'), 10) || 0) % 24) * 60 + (parseInt(part(ps, 'minute'), 10) || 0);
};
const clock = (zone, date, is24h) => {
  const ps = parts(zone, date, { hour: 'numeric', minute: '2-digit', second: '2-digit', weekday: 'short', month: 'short', day: 'numeric', hour12: !is24h });
  return {
    time: `${part(ps, 'hour')}:${part(ps, 'minute')}`,
    sec: part(ps, 'second'),
    meridiem: is24h ? '' : (part(ps, 'dayPeriod') || ''),
    day: `${part(ps, 'weekday')} ${part(ps, 'month')} ${part(ps, 'day')}`,
  };
};
const tzShort = (zone, date) =>
  new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' })
    .formatToParts(date).find((p) => p.type === 'timeZoneName')?.value || zone;
const hhmm = (mins, is24h) => {
  const m = ((mins % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0');
  if (is24h) return `${String(h).padStart(2, '0')}:${mm}`;
  return `${h % 12 || 12}:${mm} ${h >= 12 ? 'PM' : 'AM'}`;
};

// Circular-axis band helper: [from,to) in minutes → 1–2 linear segments
// clipped to [0,1440], so bands that wrap midnight render correctly.
const clampSegs = (from, to) => {
  const span = ((to - from) % 1440 + 1440) % 1440 || 1440;
  if (span === 1440) return [{ from: 0, to: 1440 }];
  const f = ((from % 1440) + 1440) % 1440;
  const t = f + span;
  return t <= 1440 ? [{ from: f, to: t }] : [{ from: f, to: 1440 }, { from: 0, to: t - 1440 }];
};
const segOverlap = (a, b) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));

// Settings may hold legacy hour values (<=24) — normalize to minutes-of-day.
const toMins = (v, dfltH) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return dfltH * 60;
  return n <= 24 ? n * 60 : Math.min(1439, n);
};
// Sightings store {date, start, dur} — start + how long it lasted.
// Legacy {from,to} entries still read via these accessors.
const obsStart = (o) => (Number.isFinite(o?.start) ? o.start : o?.from);
const obsEnd = (o) => (Number.isFinite(o?.start) && Number.isFinite(o?.dur) ? o.start + o.dur : o?.to);
const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720];
const durLabel = (m) => (m < 60 ? `${m}m` : m % 60 ? `${Math.floor(m / 60)}h${m % 60}m` : `${m / 60}h`);

const median = (arr) => {
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};

// One side of the dual clock — name, tz abbreviation, big time, date,
// tinted by the phase of day. `chip` renders a per-person settings gear.
const ClockCard = ({ name, c, align, chip }) => {
  const ph = phaseOf(Math.floor(c.mins / 60));
  const Icon = ph.icon;
  return (
    <div className={`relative flex-1 rounded-xl border border-gray-200 dark:border-gray-700 bg-gradient-to-br ${ph.tint} to-transparent p-3 ${align}`}>
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 truncate">{name} · {c.tz}</span>
        <span className="flex items-center gap-0.5 shrink-0">
          {chip}
          <Icon className="w-3.5 h-3.5 text-gray-400" />
        </span>
      </div>
      <div className="mt-1 text-xl sm:text-2xl font-bold tabular-nums text-gray-900 dark:text-white">
        {c.time}<span className="text-xs font-medium text-gray-400">:{c.sec}</span>
        {c.meridiem && <span className="text-sm font-semibold text-gray-500 dark:text-gray-400 ml-1">{c.meridiem}</span>}
      </div>
      <div className="text-[11px] text-gray-500 dark:text-gray-400">{c.day}</div>
    </div>
  );
};

/**
 * WorldTimeWidget — "is it early or late for them" at a glance.
 *
 * Dual live clocks, a 24-hour band showing the friend's awake window on
 * THEIR clock axis with a now-marker, an awake/asleep verdict, and the
 * awake window translated into your timezone. Friend name/zone + their
 * schedule come from the standard widget settings gear (widgetSchema).
 */
const WorldTimeWidget = () => {
  const { values, setSetting } = useWidgetSettings('world-time');
  const { friendName = 'Friend', myName = 'You', myZone = 'America/New_York', friendZone = 'Europe/Vienna', format = '12h' } = values;
  const is24h = format === '24h';
  const workStartM = toMins(values.myWorkStart, 9);
  const workEndM = toMins(values.myWorkEnd, 17);
  const myWakeM = toMins(values.myWakeHour, 7);
  const mySleepM = toMins(values.mySleepHour, 0);
  const myLunchStartM = toMins(values.myLunchStart, 12);
  const myLunchEndM = toMins(values.myLunchEnd, 13);
  const myAwake = clampSegs(myWakeM, mySleepM);
  const lunchMine = clampSegs(myLunchStartM, myLunchEndM);

  // Friend profiles — `friends` is a saved list; the active one overrides
  // the flat friend_* defaults. Observed ranges feed the predicted window.
  const friends = Array.isArray(values.friends) ? values.friends : [];
  const activeIdx = Math.min(Math.max(0, values.activeFriend ?? 0), Math.max(0, friends.length - 1));
  const friend = friends[activeIdx] || null;
  const fName = friend?.name || friendName;
  const fZone = friend?.zone || friendZone;
  const wakeM = friend?.wakeM ?? toMins(values.wakeHour, 7);
  const sleepM = friend?.sleepM ?? toMins(values.sleepHour, 23);
  const observed = Array.isArray(friend?.observed)
    ? friend.observed.filter((o) => Number.isFinite(obsStart(o)) && Number.isFinite(obsEnd(o)))
    : [];
  // Predicted window = median of observed on/off times. Dated log entries
  // older than 3 weeks stop counting — the estimate tracks recent habits.
  const recent = observed.filter((o) => !o.date || (Date.now() - new Date(o.date).getTime()) <= 21 * 86400e3);
  const predicted = recent.length
    ? { from: median(recent.map(obsStart)), to: median(recent.map(obsEnd)), n: recent.length }
    : null;
  const onlineStartM = predicted ? predicted.from : (friend?.onlineStartM ?? toMins(values.friendOnlineStart, 17));
  const onlineEndM = predicted ? predicted.to : (friend?.onlineEndM ?? toMins(values.friendOnlineEnd, 23));
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [friendDraft, setFriendDraft] = useState(null); // {idx,name,zone,wakeM,sleepM,onlineStartM,onlineEndM,observed}
  const [learnedActive, setLearnedActive] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const learnedMine = learnedActive ? clampSegs(learnedActive.from, learnedActive.to) : [];

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let alive = true;
    fetchSummary()
      .then((summary) => {
        const active = (summary || []).find((item) => item.kind === 'app.active');
        const window = active ? activeWindowFromHours(active.hours || {}) : null;
        if (alive) setLearnedActive(window ? { ...window, count: active.count } : null);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // active-window unlock — if the user never set their wake/sleep times,
  // fill them from the learned daily-activity window (once, non-destructive:
  // an explicit saved value always wins).
  const unlocks = useUnlocks();
  const autofilled = useRef(false);
  useEffect(() => {
    if (autofilled.current || !unlocks['active-window'] || !learnedActive) return;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('widget_settings_world-time') || '{}'); } catch { /* private mode */ }
    if (saved.myWakeHour !== undefined || saved.mySleepHour !== undefined) return;
    autofilled.current = true;
    setSetting('myWakeHour', Math.round(learnedActive.from / 60));
    setSetting('mySleepHour', Math.round((learnedActive.to % 1440) / 60));
    trackWidget('world-time', 'active_window.autofill', { from: learnedActive.from, to: learnedActive.to });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocks, learnedActive]);

  useEffect(() => {
    if (!friendsOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { setFriendsOpen(false); setFriendDraft(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [friendsOpen]);

  const my = useMemo(() => ({ ...clock(myZone, now, is24h), mins: minsOfDay(myZone, now), tz: tzShort(myZone, now) }), [now, myZone, is24h]);
  const their = useMemo(() => ({ ...clock(fZone, now, is24h), mins: minsOfDay(fZone, now), tz: tzShort(fZone, now) }), [now, fZone, is24h]);

  // Signed offset (their clock − mine), snapped into (-12h, +12h].
  let diffMin = their.mins - my.mins;
  if (diffMin <= -720) diffMin += 1440;
  if (diffMin > 720) diffMin -= 1440;
  const diffH = diffMin / 60;
  const diffTxt = diffH === 0 ? 'same time' : `${Math.abs(diffH)}h ${diffH > 0 ? 'ahead' : 'behind'}`;

  // Awake band on their axis — wraps midnight when sleep < wake.
  const wraps = sleepM <= wakeM;
  const awake = wraps ? their.mins >= wakeM || their.mins < sleepM : their.mins >= wakeM && their.mins < sleepM;
  const untilBoundary = awake
    ? (wraps && their.mins >= wakeM ? sleepM + 1440 - their.mins : sleepM - their.mins)
    : (their.mins < wakeM ? wakeM - their.mins : wakeM + 1440 - their.mins);
  const ubH = Math.floor(untilBoundary / 60), ubM = untilBoundary % 60;
  const untilTxt = `${ubH ? `${ubH}h ` : ''}${ubM}m`;

  const windingDown = awake && untilBoundary <= 60;
  const verdict = !awake
    ? { cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30', icon: AlarmClockOff, text: `Likely asleep — wakes in ~${untilTxt}` }
    : windingDown
      ? { cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30', icon: Sunset, text: `Getting late — sleeps in ~${untilTxt}` }
      : { cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', icon: AlarmClock, text: `Awake — good time to reach out` };

  // Their awake window translated into MY timezone.
  const reachStart = wakeM - diffMin, reachEnd = sleepM - diffMin;
  const dayDiff = their.day !== my.day;

  // My work window mapped onto HIS axis + how much lands in his awake time.
  const awakeSegs = clampSegs(wakeM, sleepM);
  const workSegs = clampSegs(workStartM + diffMin, workEndM + diffMin);
  const sharedMin = workSegs.reduce((s, w) => s + awakeSegs.reduce((x, a) => x + segOverlap(w, a), 0), 0);
  const workLenM = ((workEndM - workStartM) % 1440 + 1440) % 1440 || 1440;
  const sharedH = Math.round((sharedMin / 60) * 10) / 10;
  const sharedTxt = sharedMin >= workLenM
    ? 'all while they\'re awake'
    : `${sharedH}h shared, ${Math.round(((workLenM - sharedMin) / 60) * 10) / 10}h while they're out`;

  // His "usually online" window on his axis → status + your-tz translation.
  const onlineSegs = clampSegs(onlineStartM, onlineEndM);
  const isOnlineNow = onlineSegs.some((s) => their.mins >= s.from && their.mins < s.to);
  const untilOnline = isOnlineNow ? 0 : (() => {
    // minutes until the next online-segment start on his axis
    let best = 1440;
    for (const s of onlineSegs) {
      const d = s.from >= their.mins ? s.from - their.mins : s.from + 1440 - their.mins;
      if (d < best) best = d;
    }
    return best === 1440 ? 0 : best;
  })();
  const uoH = Math.floor(untilOnline / 60), uoM = untilOnline % 60;
  // His online window translated to your timezone + where it meets your work.
  const onlineMine = clampSegs(onlineStartM - diffMin, onlineEndM - diffMin);
  const workMine = clampSegs(workStartM, workEndM);
  const catchSegs = onlineMine.flatMap((o) =>
    workMine.map((w) => ({ from: Math.max(o.from, w.from), to: Math.min(o.to, w.to) }))
      .filter((s) => s.to > s.from));

  // ---- Multi-person compare -------------------------------------------
  // Friends flagged `shown` each get a compare row. All bands render on
  // YOUR 24h axis so aligned color = shared time at a glance.
  const shownFriends = friends.filter((f) => f.shown);
  const comparePeople = shownFriends.length
    ? shownFriends
    : (friend ? [friend] : []); // fall back to the active profile
  const segListOverlap = (a, b) => a.flatMap((x) =>
    b.map((y) => ({ from: Math.max(x.from, y.from), to: Math.min(x.to, y.to) }))
      .filter((s) => s.to > s.from));
  const people = comparePeople.map((f) => {
    const z = f.zone || fZone;
    const t = { mins: minsOfDay(z, now) };
    let d = t.mins - my.mins;
    if (d <= -720) d += 1440;
    if (d > 720) d -= 1440;
    const obs = Array.isArray(f.observed)
      ? f.observed.filter((o) => Number.isFinite(obsStart(o)) && Number.isFinite(obsEnd(o)) && (!o.date || (Date.now() - new Date(o.date).getTime()) <= 21 * 86400e3))
      : [];
    const onFrom = obs.length ? median(obs.map(obsStart)) : (f.onlineStartM ?? 1020);
    const onTo = obs.length ? median(obs.map(obsEnd)) : (f.onlineEndM ?? 1380);
    const wM = f.wakeM ?? 420, sM = f.sleepM ?? 1380;
    const awakeMine = clampSegs(wM - d, sM - d);
    const onlineP = clampSegs(onFrom - d, onTo - d);
    // Their work window — auto mode = 9h shift ending when they come online.
    const workP = f.workAuto !== false
      ? clampSegs(onFrom - 540 - d, onFrom - d)
      : clampSegs((f.workStartM ?? onFrom - 540) - d, (f.workEndM ?? onFrom) - d);
    const awakeNow = awakeMine.some((s) => my.mins >= s.from && my.mins < s.to);
    const onlineNow = onlineP.some((s) => my.mins >= s.from && my.mins < s.to);
    return { f, z, t, diffMin: d, awakeMine, onlineP, workP, awakeNow, onlineNow };
  });
  // Everyone's online windows ∩ your non-work time → "time together".
  const myFree = [];
  let freeCursor = 0;
  [...workMine].sort((a, b) => a.from - b.from).forEach((w) => {
    if (w.from > freeCursor) myFree.push({ from: freeCursor, to: w.from });
    freeCursor = Math.max(freeCursor, w.to);
  });
  if (freeCursor < 1440) myFree.push({ from: freeCursor, to: 1440 });
  // Together time counts only while you're awake — not just off the clock.
  const myFreeAwake = segListOverlap(myFree, myAwake);
  const togetherSegs = people.length
    ? people.reduce((acc, p) => segListOverlap(acc, p.onlineP), myFreeAwake)
    : [];
  const allOnlineNow = people.length > 0 && people.every((p) => p.onlineNow)
    && myFreeAwake.some((s) => my.mins >= s.from && my.mins < s.to);

  return (
    <div className="mb-6 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm p-4">
      <div className="flex items-center gap-2 mb-3">
        <Globe2 className="w-4 h-4 text-primary-500" />
        <h3 className="text-sm font-bold text-gray-900 dark:text-white">World Time</h3>
        <div className="relative">
          <button
            type="button"
            onClick={() => { trackWidget('world-time', 'profiles.open'); setFriendsOpen((o) => !o); }}
            title="Friend profiles"
            className={`flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md transition-colors ${friendsOpen ? 'bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-300' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 hover:text-primary-600 dark:hover:text-primary-300'}`}
          >
            <Users className="w-3 h-3" />{fName} ▾
          </button>
          {friendsOpen && (
            <>
              <button type="button" aria-label="Close profiles" className="fixed inset-0 z-[80] cursor-default" onClick={() => { setFriendsOpen(false); setFriendDraft(null); }} />
              <div className="absolute left-0 top-7 z-[85] w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-2xl p-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Friend profiles</span>
                <button type="button" onClick={() => { setFriendsOpen(false); setFriendDraft(null); }} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" title="Close"><X className="w-3.5 h-3.5" /></button>
              </div>
              <div className="space-y-1 max-h-32 overflow-y-auto scrollbar-3d">
                {friends.map((f, i) => (
                  <div key={`${f.name}-${i}`} className={`flex items-center gap-2 px-1.5 py-1 rounded-lg ${i === activeIdx ? 'bg-primary-50 dark:bg-primary-900/20' : ''}`}>
                    <button type="button" onClick={() => setSetting('activeFriend', i)} className="flex-1 min-w-0 text-left">
                      <span className={`block text-xs font-medium truncate ${i === activeIdx ? 'text-primary-700 dark:text-primary-300' : 'text-gray-700 dark:text-gray-200'}`}>
                        {f.name}{f.role ? <span className="ml-1 text-[8px] font-bold uppercase tracking-wide px-1 rounded bg-pink-500/15 text-pink-500">{f.role}</span> : null}
                      </span>
                      <span className="block text-[10px] text-gray-400 truncate">
                        {f.zone?.split('/').pop()?.replace('_', ' ')}
                        {f.observed?.length ? ` · ${f.observed.length} log entr${f.observed.length === 1 ? 'y' : 'ies'}${f.observed.findLast?.((o) => o.date)?.date ? ` · last ${f.observed.findLast((o) => o.date).date.slice(5)}` : ''}` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSetting('friends', friends.map((x, j) => j === i ? { ...x, shown: !x.shown } : x))}
                      title={f.shown ? 'Hide from compare rows' : 'Show in compare rows'}
                      className={`shrink-0 ${f.shown ? 'text-primary-500' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
                    >
                      <Users className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => setFriendDraft({ idx: i, ...f })} className="text-gray-400 hover:text-primary-500 shrink-0" title="Edit"><Pencil className="w-3 h-3" /></button>
                    <button type="button" onClick={() => setSetting('friends', friends.filter((_, j) => j !== i))} className="text-gray-400 hover:text-red-500 shrink-0" title="Remove"><X className="w-3 h-3" /></button>
                  </div>
                ))}
                {friends.length === 0 && <p className="text-[11px] text-gray-400 py-2 text-center">No profiles — add one below.</p>}
              </div>
              {friendDraft ? (
                <div className="mt-2 border-t border-gray-100 dark:border-gray-700 pt-2 space-y-1.5">
                  <input
                    value={friendDraft.name || ''}
                    onChange={(e) => setFriendDraft({ ...friendDraft, name: e.target.value })}
                    placeholder="Name"
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 focus:border-primary-500 focus:outline-none"
                  />
                  <input
                    value={friendDraft.role || ''}
                    onChange={(e) => setFriendDraft({ ...friendDraft, role: e.target.value })}
                    placeholder="Label (friend, girlfriend, spouse…)"
                    maxLength={14}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 focus:border-primary-500 focus:outline-none"
                  />
                  <select
                    value={friendDraft.zone || friendZone}
                    onChange={(e) => setFriendDraft({ ...friendDraft, zone: e.target.value })}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100"
                  >
                    {TZ_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  {[['wakeM', 'Wakes'], ['sleepM', 'Sleeps'], ['onlineStartM', 'Online from'], ['onlineEndM', 'Online until']].map(([k, lbl]) => (
                    <div key={k} className="flex items-center justify-between">
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">{lbl}</span>
                      <QuickTimePicker value={friendDraft[k] ?? 0} onChange={(m) => setFriendDraft({ ...friendDraft, [k]: m })} format24={is24h} />
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-[11px] text-gray-500 dark:text-gray-400">Work (their time)</span>
                    <button
                      type="button"
                      onClick={() => setFriendDraft({ ...friendDraft, workAuto: !(friendDraft.workAuto !== false) })}
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md transition-colors ${friendDraft.workAuto !== false ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400'}`}
                    >Auto</button>
                  </div>
                  {friendDraft.workAuto !== false ? (
                    <p className="text-[10px] text-gray-400 leading-snug">
                      Auto-calculated: a 9h shift ending when they come online
                      {(() => {
                        const dObs = (friendDraft.observed || []).filter((o) => Number.isFinite(obsStart(o)) && Number.isFinite(obsEnd(o)));
                        const os = dObs.length ? median(dObs.map(obsStart)) : (friendDraft.onlineStartM ?? 1020);
                        return ` → ${hhmm(((os - 540) % 1440 + 1440) % 1440, is24h)}–${hhmm(os, is24h)}`;
                      })()}
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-gray-500 dark:text-gray-400">Work from</span>
                        <QuickTimePicker value={friendDraft.workStartM ?? 540} onChange={(m) => setFriendDraft({ ...friendDraft, workStartM: m })} format24={is24h} />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-gray-500 dark:text-gray-400">Work until</span>
                        <QuickTimePicker value={friendDraft.workEndM ?? 1020} onChange={(m) => setFriendDraft({ ...friendDraft, workEndM: m })} format24={is24h} />
                      </div>
                      <p className="text-right text-[10px] text-gray-400">{durLabel(((friendDraft.workEndM ?? 1020) - (friendDraft.workStartM ?? 540) + 1440) % 1440 || 1440)} shift</p>
                    </>
                  )}
                  <div className="pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">Online log — drives the estimate</span>
                      <span className="text-[10px] text-gray-400">{(friendDraft.observed || []).length} logged</span>
                    </div>
                    <div className="mt-1 max-h-40 overflow-y-auto scrollbar-3d space-y-1.5 pr-0.5">
                      {(friendDraft.observed || []).map((o, i) => {
                        const setObs = (patch) => setFriendDraft({ ...friendDraft, observed: friendDraft.observed.map((x, j) => j === i ? { ...x, ...patch } : x) });
                        const mode = o.mode ?? 'range';
                        const switchMode = (m) => setObs(m === 'dur'
                          ? { mode: 'dur', start: obsStart(o) ?? 0, dur: Number.isFinite(o.dur) ? o.dur : Math.max(15, (obsEnd(o) ?? 60) - (obsStart(o) ?? 0)) }
                          : { mode: 'range', from: obsStart(o) ?? 0, to: obsEnd(o) ?? ((obsStart(o) ?? 0) + 60) });
                        const move = (dir) => {
                          const j = i + dir;
                          if (j < 0 || j >= friendDraft.observed.length) return;
                          const next = [...friendDraft.observed];
                          [next[i], next[j]] = [next[j], next[i]];
                          setFriendDraft({ ...friendDraft, observed: next });
                        };
                        return (
                          <div key={`${o.date || ''}-${o.from}-${o.to}-${i}`} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 px-1.5 py-1">
                            <div className="flex items-center gap-1">
                              <QuickDatePicker
                                value={o.date}
                                onChange={(v) => setObs({ date: v })}
                                className="flex-1 min-w-0"
                              />
                              <button type="button" onClick={() => move(-1)} disabled={i === 0} title="Move up" className="p-0.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 disabled:opacity-30"><ChevronUp className="w-3.5 h-3.5" /></button>
                              <button type="button" onClick={() => move(1)} disabled={i === friendDraft.observed.length - 1} title="Move down" className="p-0.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 disabled:opacity-30"><ChevronDown className="w-3.5 h-3.5" /></button>
                              <button type="button" onClick={() => setFriendDraft({ ...friendDraft, observed: friendDraft.observed.filter((_, j) => j !== i) })} title="Remove" className="p-0.5 text-gray-400 hover:text-red-500"><X className="w-3.5 h-3.5" /></button>
                            </div>
                            <div className="flex items-center gap-1 mt-1">
                              <span className="text-[9px] text-gray-400">log as</span>
                              <div className="ml-auto flex rounded-md overflow-hidden border border-gray-200 dark:border-gray-600 text-[9px] font-semibold">
                                {[['range', 'A→B'], ['dur', 'Start+len']].map(([m, lbl]) => (
                                  <button
                                    type="button"
                                    key={m}
                                    onClick={() => switchMode(m)}
                                    className={`px-1.5 py-0.5 ${mode === m ? 'bg-primary-600 text-white' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
                                  >{lbl}</button>
                                ))}
                              </div>
                            </div>
                            {mode === 'range' ? (
                              <div className="mt-1">
                                <div className="flex items-center justify-between">
                                  <QuickTimePicker value={o.from ?? 0} onChange={(m) => setObs({ from: m })} format24={is24h} />
                                  <span className="text-gray-400 text-[10px] px-0.5">→</span>
                                  <QuickTimePicker value={o.to ?? 0} onChange={(m) => setObs({ to: m })} format24={is24h} />
                                </div>
                                {o.to > o.from && <div className="text-right text-[9px] text-gray-400 mt-0.5">lasted {durLabel(o.to - o.from)}</div>}
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 mt-1">
                                <QuickTimePicker value={o.start ?? 0} onChange={(m) => setObs({ start: m })} format24={is24h} />
                                <span className="text-gray-400 text-[9px] shrink-0">for</span>
                                <select
                                  value={o.dur ?? 120}
                                  onChange={(e) => setObs({ dur: Number(e.target.value) })}
                                  className="px-1.5 py-1 text-[11px] rounded-md border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200"
                                >
                                  {DURATIONS.map((d) => <option key={d} value={d}>{durLabel(d)}</option>)}
                                </select>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => { trackWidget('world-time', 'profile.log.add'); setFriendDraft({ ...friendDraft, observed: [...(friendDraft.observed || []), { date: new Date().toISOString().slice(0, 10), mode: 'dur', start: friendDraft.onlineStartM ?? 1020, dur: 120 }] }); }}
                      className="mt-1.5 w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-dashed border-primary-400/60 text-[11px] font-semibold text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/30 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" /> Log an entry
                    </button>
                  </div>
                  <div className="flex gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={!(friendDraft.name || '').trim()}
                      onClick={() => {
                        const next = [...friends];
                        const entry = { name: friendDraft.name.trim(), role: (friendDraft.role || '').trim(), zone: friendDraft.zone, wakeM: friendDraft.wakeM, sleepM: friendDraft.sleepM, onlineStartM: friendDraft.onlineStartM, onlineEndM: friendDraft.onlineEndM, workAuto: friendDraft.workAuto !== false, workStartM: friendDraft.workStartM, workEndM: friendDraft.workEndM, shown: friendDraft.shown ?? friendDraft.idx < 0, observed: friendDraft.observed || [] };
                        if (friendDraft.idx >= 0) next[friendDraft.idx] = entry; else next.push(entry);
                        setSetting('friends', next);
                        setSetting('activeFriend', friendDraft.idx >= 0 ? friendDraft.idx : next.length - 1);
                        trackWidget('world-time', friendDraft.idx >= 0 ? 'profile.save' : 'profile.add', { name: entry.name, observed: entry.observed.length });
                        setFriendDraft(null);
                      }}
                      className="flex-1 py-1.5 rounded-lg text-xs font-semibold bg-primary-600 text-white disabled:opacity-50"
                    >{friendDraft.idx >= 0 ? 'Save' : 'Add friend'}</button>
                    <button type="button" onClick={() => setFriendDraft(null)} className="px-3 py-1.5 rounded-lg text-xs text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700">Cancel</button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setFriendDraft({ idx: -1, name: '', zone: 'Europe/Vienna', wakeM, sleepM, onlineStartM, onlineEndM, workAuto: true, observed: [] })}
                  className="mt-2 w-full py-1.5 rounded-lg text-xs font-semibold text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/30"
                >+ Add a friend</button>
              )}
              </div>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => { const next = is24h ? '12h' : '24h'; trackWidget('world-time', 'format.toggle', { format: next }); setSetting('format', next); }}
          title={`Switch to ${is24h ? '12' : '24'}-hour time`}
          className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 hover:bg-primary-100 dark:hover:bg-primary-900/40 hover:text-primary-600 dark:hover:text-primary-300 transition-colors"
        >
          {is24h ? '24h' : '12h'}
        </button>
        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary-500/10 text-primary-500">{diffTxt}</span>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <ClockCard
          name={myName} c={my} align="text-left"
          chip={<WidgetSettingsButton widgetId="world-time" fields={['myName', 'myZone', 'myWakeHour', 'mySleepHour', 'myWorkStart', 'myWorkEnd', 'myLunchStart', 'myLunchEnd', 'format']} />}
        />
        <ClockCard
          name={fName} c={their} align="text-right"
          chip={<WidgetSettingsButton widgetId="world-time" fields={['friendName', 'friendZone', 'wakeHour', 'sleepHour', 'friendOnlineStart', 'friendOnlineEnd']} />}
        />
      </div>

      {/* Their 24h — awake window with the now-marker */}
      <div className="mt-3">
        <div className="flex justify-between text-[9px] font-medium text-gray-400 mb-1 px-0.5">
          <span>{fName}'s day</span>
          <span>{is24h ? '0      6      12      18      24' : '12a     6a     12p     6p     12a'}</span>
        </div>
        {/* three tracks on THEIR 24h axis: awake / usually-online / my work */}
        <div className="relative h-4 rounded-full overflow-hidden bg-slate-700/40">
          {awakeSegs.map((s) => (
            <div key={`a${s.from}`} className="absolute top-0 h-1/3 bg-emerald-500/70" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
          ))}
          {onlineSegs.map((s) => (
            <div key={`o${s.from}`} className="absolute top-1/3 h-1/3 bg-amber-400/70" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
          ))}
          {workSegs.map((s) => (
            <div key={`w${s.from}`} className="absolute bottom-0 h-1/3 bg-indigo-400/70" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
          ))}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_4px_rgba(255,255,255,0.9)]"
            style={{ left: `${(their.mins / 1440) * 100}%` }}
          />
        </div>
        <div className="flex gap-3 mt-1 px-0.5 text-[9px] font-medium text-gray-400">
          <span><i className="inline-block w-2 h-2 rounded-sm bg-emerald-500/70 mr-1" />awake</span>
          <span><i className="inline-block w-2 h-2 rounded-sm bg-amber-400/70 mr-1" />usually online</span>
          <span><i className="inline-block w-2 h-2 rounded-sm bg-indigo-400/70 mr-1" />your work</span>
          {learnedMine.length > 0 && <span><i className="inline-block w-2 h-2 rounded-sm bg-cyan-300/80 mr-1" />learned active</span>}
        </div>
      </div>

      {/* Compare rows — everyone on YOUR axis; aligned color = shared time */}
      {people.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <div className="flex items-center gap-2 text-[9px] font-medium text-gray-400 px-0.5">
            <span className="w-20 shrink-0" />
            <span className="flex-1 text-center">your 24h clock — aligned bands = time you share</span>
            <span className="w-12 shrink-0 text-right">their time</span>
          </div>
          {/* your own row — work window */}
          <div className="flex items-center gap-2">
            <span className="w-20 shrink-0 text-[10px] font-semibold text-gray-600 dark:text-gray-300 truncate">{myName}</span>
            <div className="relative flex-1 h-3 rounded-full bg-slate-700/30 overflow-hidden">
              {myAwake.map((s) => (
                <div key={`ma${s.from}`} className="absolute top-0 bottom-0 bg-emerald-500/35" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
              ))}
              {workMine.map((s) => (
                <div key={`mw${s.from}`} className="absolute top-0 bottom-0 bg-indigo-400/70" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
              ))}
              {lunchMine.map((s) => (
                <div key={`ml${s.from}`} className="absolute bottom-0 h-1 bg-indigo-200/80" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
              ))}
              {learnedMine.map((s) => (
                <div key={`ma-learned${s.from}`} className="absolute top-0 h-0.5 bg-cyan-300/90" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
              ))}
              <div className="absolute top-0 bottom-0 w-0.5 bg-white/90" style={{ left: `${(my.mins / 1440) * 100}%` }} />
            </div>
            <span className="w-12 shrink-0 text-right text-[10px] tabular-nums text-gray-500 dark:text-gray-400">{my.time}</span>
          </div>
          {people.map((p) => (
            <div key={`cmp-${p.f.name}`} className="flex items-center gap-2">
              <span className="w-20 shrink-0 flex items-center gap-1 min-w-0">
                <span className="text-[10px] font-semibold text-gray-600 dark:text-gray-300 truncate">{p.f.name}</span>
                {p.f.role && <span className="text-[8px] font-bold uppercase tracking-wide px-1 rounded bg-pink-500/15 text-pink-500 shrink-0">{p.f.role}</span>}
              </span>
              <div className="relative flex-1 h-3 rounded-full bg-slate-700/30 overflow-hidden">
                {p.awakeMine.map((s) => (
                  <div key={`pa${s.from}`} className="absolute top-0 bottom-0 bg-emerald-500/60" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
                ))}
                {p.onlineP.map((s) => (
                  <div key={`po${s.from}`} className="absolute top-0 bottom-0 border-t-2 border-amber-400 bg-amber-400/25" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
                ))}
                {p.workP.map((s) => (
                  <div key={`pw${s.from}`} className="absolute bottom-0 h-1 bg-indigo-400/80" style={{ left: `${(s.from / 1440) * 100}%`, width: `${((s.to - s.from) / 1440) * 100}%` }} />
                ))}
                <div className="absolute top-0 bottom-0 w-0.5 bg-white/90" style={{ left: `${(my.mins / 1440) * 100}%` }} />
              </div>
              <span className={`w-12 shrink-0 text-right text-[10px] tabular-nums ${p.onlineNow ? 'text-amber-500 font-bold' : p.awakeNow ? 'text-emerald-500' : 'text-gray-400'}`}>
                {p.onlineNow ? 'online' : clock(p.z, now, is24h).time}
              </span>
            </div>
          ))}
          {(togetherSegs.length > 0 || allOnlineNow) && (
            <div className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${allOnlineNow ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-indigo-500/10 text-indigo-400 dark:text-indigo-300 border-indigo-500/25'}`}>
              <Users className="w-3.5 h-3.5 shrink-0" />
              {allOnlineNow
                ? 'Everyone\'s on right now — go play'
                : `Time together (your time): ${togetherSegs.map((s) => `${hhmm(s.from, is24h)}–${hhmm(s.to, is24h)}`).join(', ')}`}
            </div>
          )}
        </div>
      )}

      <div className={`mt-3 flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${verdict.cls}`}>
        <verdict.icon className="w-3.5 h-3.5 shrink-0" />
        {verdict.text}
        {dayDiff && <span className="ml-auto font-normal opacity-75">different day</span>}
      </div>

      <div className="mt-2 space-y-1 text-[11px] text-gray-500 dark:text-gray-400 px-0.5">
        <div>
          Reachable window, your time: <span className="font-semibold text-gray-700 dark:text-gray-200">{hhmm(reachStart, is24h)} – {hhmm(reachEnd, is24h)}</span>
        </div>
        <div>
          {predicted ? 'Most likely online, your time' : 'Usually online, your time'}: <span className="font-semibold text-gray-700 dark:text-gray-200">{hhmm(onlineStartM - diffMin, is24h)} – {hhmm(onlineEndM - diffMin, is24h)}</span>
          {predicted && <span className="ml-1 text-[10px] text-gray-400">(from {predicted.n} log entr{predicted.n === 1 ? 'y' : 'ies'})</span>}
          {isOnlineNow
            ? <span className="ml-1.5 font-semibold text-emerald-500">· online now</span>
            : <span className="ml-1.5">· next in ~{uoH ? `${uoH}h ` : ''}{uoM}m</span>}
        </div>
        <div>
          Your work → their time: <span className="font-semibold text-gray-700 dark:text-gray-200">{hhmm(workStartM + diffMin, is24h)} – {hhmm(workEndM + diffMin, is24h)}</span> · {sharedTxt}
        </div>
        {catchSegs.length > 0 && (
          <div className="font-semibold text-indigo-500 dark:text-indigo-300">
            Best catch window (your time): {catchSegs.map((s) => `${hhmm(s.from, is24h)}–${hhmm(s.to, is24h)}`).join(', ')}
          </div>
        )}
      </div>
    </div>
  );
};

export default WorldTimeWidget;
