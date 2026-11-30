import { useEffect, useMemo, useState } from 'react';
import { Globe2, Moon, Sun, Sunrise, Sunset, AlarmClock, AlarmClockOff } from 'lucide-react';
import useWidgetSettings from '../../widgets/useWidgetSettings';
import WidgetSettingsButton from './WidgetSettingsButton';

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
  const wake = Math.min(23, Math.max(0, values.wakeHour ?? 7));
  const sleep = Math.min(23, Math.max(0, values.sleepHour ?? 23));
  const workStart = Math.min(23, Math.max(0, values.myWorkStart ?? 9));
  const workEnd = Math.min(23, Math.max(0, values.myWorkEnd ?? 17));
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const my = useMemo(() => ({ ...clock(myZone, now, is24h), mins: minsOfDay(myZone, now), tz: tzShort(myZone, now) }), [now, myZone, is24h]);
  const their = useMemo(() => ({ ...clock(friendZone, now, is24h), mins: minsOfDay(friendZone, now), tz: tzShort(friendZone, now) }), [now, friendZone, is24h]);

  // Signed offset (their clock − mine), snapped into (-12h, +12h].
  let diffMin = their.mins - my.mins;
  if (diffMin <= -720) diffMin += 1440;
  if (diffMin > 720) diffMin -= 1440;
  const diffH = diffMin / 60;
  const diffTxt = diffH === 0 ? 'same time' : `${Math.abs(diffH)}h ${diffH > 0 ? 'ahead' : 'behind'}`;

  // Awake band on their axis — wraps midnight when sleep < wake.
  const wakeM = wake * 60, sleepM = sleep * 60;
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
  const workSegs = clampSegs(workStart * 60 + diffMin, workEnd * 60 + diffMin);
  const sharedMin = workSegs.reduce((s, w) => s + awakeSegs.reduce((x, a) => x + segOverlap(w, a), 0), 0);
  const workLenH = ((workEnd - workStart) % 24 + 24) % 24 || 24;
  const sharedH = Math.round((sharedMin / 60) * 10) / 10;
  const sharedTxt = sharedMin >= workLenH * 60
    ? 'all while they\'re awake'
    : `${sharedH}h shared, ${Math.round(((workLenH * 60 - sharedMin) / 60) * 10) / 10}h while they're out`;

  // His "usually online" window on his axis → status + your-tz translation.
  const onlineStart = Math.min(23, Math.max(0, values.friendOnlineStart ?? 17));
  const onlineEnd = Math.min(23, Math.max(0, values.friendOnlineEnd ?? 23));
  const onlineSegs = clampSegs(onlineStart * 60, onlineEnd * 60);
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
  const onlineMine = clampSegs(onlineStart * 60 - diffMin, onlineEnd * 60 - diffMin);
  const workMine = clampSegs(workStart * 60, workEnd * 60);
  const catchSegs = onlineMine.flatMap((o) =>
    workMine.map((w) => ({ from: Math.max(o.from, w.from), to: Math.min(o.to, w.to) }))
      .filter((s) => s.to > s.from));

  return (
    <div className="mb-6 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm p-4">
      <div className="flex items-center gap-2 mb-3">
        <Globe2 className="w-4 h-4 text-primary-500" />
        <h3 className="text-sm font-bold text-gray-900 dark:text-white">World Time</h3>
        <button
          type="button"
          onClick={() => setSetting('format', is24h ? '12h' : '24h')}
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
          chip={<WidgetSettingsButton widgetId="world-time" fields={['myName', 'myZone', 'myWorkStart', 'myWorkEnd', 'format']} />}
        />
        <ClockCard
          name={friendName} c={their} align="text-right"
          chip={<WidgetSettingsButton widgetId="world-time" fields={['friendName', 'friendZone', 'wakeHour', 'sleepHour', 'friendOnlineStart', 'friendOnlineEnd']} />}
        />
      </div>

      {/* Their 24h — awake window with the now-marker */}
      <div className="mt-3">
        <div className="flex justify-between text-[9px] font-medium text-gray-400 mb-1 px-0.5">
          <span>{friendName}'s day</span>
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
        </div>
      </div>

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
          Usually online, your time: <span className="font-semibold text-gray-700 dark:text-gray-200">{hhmm(onlineStart * 60 - diffMin, is24h)} – {hhmm(onlineEnd * 60 - diffMin, is24h)}</span>
          {isOnlineNow
            ? <span className="ml-1.5 font-semibold text-emerald-500">· online now</span>
            : <span className="ml-1.5">· next in ~{uoH ? `${uoH}h ` : ''}{uoM}m</span>}
        </div>
        <div>
          Your work → their time: <span className="font-semibold text-gray-700 dark:text-gray-200">{hhmm(workStart * 60 + diffMin, is24h)} – {hhmm(workEnd * 60 + diffMin, is24h)}</span> · {sharedTxt}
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
