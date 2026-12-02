const db = require('../database/db');

// ============================================================================
// learningInsights — reusable behavioral-profile queries on top of
// user_learning_events. Any router/handler can require() this to consume
// learned usage data (personalization, scheduling, predictions, feature
// gating) without duplicating aggregation SQL.
// ============================================================================

const localParts = (createdAt, tz) => {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz || 'UTC', hour12: false, hour: '2-digit', weekday: 'short' });
    const parts = Object.fromEntries(fmt.formatToParts(new Date(createdAt)).map((p) => [p.type, p.value]));
    const dayMap = { Sun: '0', Mon: '1', Tue: '2', Wed: '3', Thu: '4', Fri: '5', Sat: '6' };
    return { hour: String(Number(parts.hour) % 24), day: dayMap[parts.weekday] || '0' };
  } catch {
    const t = new Date(createdAt);
    return { hour: String(t.getHours()), day: String(t.getDay()) };
  }
};

// Longest contiguous run of "active" hours on a circular 24h histogram
// → { from, to } minutes-of-day (the user's learned daily window).
const activeWindowFromHours = (hours) => {
  const counts = Array.from({ length: 24 }, (_, h) => hours[String(h)] || 0);
  const peak = Math.max(...counts);
  if (peak < 3) return null;
  const on = counts.map((c) => c >= Math.max(2, peak * 0.2));
  if (on.every(Boolean)) return { from: 0, to: 1440 };
  let best = null;
  for (let start = 0; start < 24; start += 1) {
    if (!on[start] || on[(start + 23) % 24]) continue;
    let end = start;
    while (on[(end + 1) % 24] && end !== (start + 23) % 24) end = (end + 1) % 24;
    const len = (end - start + 25) % 24 || 24;
    if (!best || len > best.len) best = { start, end, len };
  }
  return best ? { from: best.start * 60, to: ((best.end + 1) % 24) * 60 || 1440 } : null;
};

/**
 * Aggregated learning profile for one user.
 * Returns { events, kinds, firstSeen, lastSeen, hours, days, topKinds,
 *           activeWindow } — `activeWindow` is the learned daily online
 * window in minutes-of-day, usable by World Time, schedulers, ntfy
 * timing, etc.
 */
const insightsForUser = async (userId, days = 30) => {
  const result = await db.query(
    `SELECT kind, data, client_tz, created_at
     FROM user_learning_events
     WHERE user_id = $1 AND created_at >= NOW() - ($2::int * INTERVAL '1 day')
     ORDER BY created_at DESC
     LIMIT 5000`,
    [userId, days]
  );
  const hours = {};
  const dow = {};
  const kindCounts = {};
  let firstSeen = null;
  let lastSeen = null;
  for (const row of result.rows) {
    const part = localParts(row.created_at, row.client_tz);
    hours[part.hour] = (hours[part.hour] || 0) + 1;
    dow[part.day] = (dow[part.day] || 0) + 1;
    kindCounts[row.kind] = (kindCounts[row.kind] || 0) + 1;
    if (!firstSeen || row.created_at < firstSeen) firstSeen = row.created_at;
    if (!lastSeen || row.created_at > lastSeen) lastSeen = row.created_at;
  }
  const topKinds = Object.entries(kindCounts)
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count);
  return {
    events: result.rows.length,
    kinds: topKinds.length,
    firstSeen,
    lastSeen,
    hours,
    days: dow,
    topKinds,
    activeWindow: activeWindowFromHours(hours),
  };
};

// True when the user is inside their learned active window right now.
const isUserProbablyActive = async (userId, tz) => {
  const { activeWindow } = await insightsForUser(userId, 14);
  if (!activeWindow) return null; // not enough data — caller decides
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz || 'UTC', hour12: false, hour: '2-digit' }).format(now)) % 24;
  const m = hour * 60 + now.getUTCMinutes();
  return activeWindow.from <= activeWindow.to
    ? m >= activeWindow.from && m < activeWindow.to
    : m >= activeWindow.from || m < activeWindow.to;
};

module.exports = { insightsForUser, isUserProbablyActive, activeWindowFromHours };
