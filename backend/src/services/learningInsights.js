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
  const on = new Set();
  counts.forEach((c, h) => { if (c >= Math.max(2, peak * 0.2)) on.add(h); });
  if (on.size === 24) return { from: 0, to: 1440 };
  let best = null;
  for (let start = 0; start < 24; start += 1) {
    if (!on.has(start) || on.has((start + 23) % 24)) continue;
    let end = start;
    while (on.has((end + 1) % 24) && end !== (start + 23) % 24) end = (end + 1) % 24;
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

// ---- Capability purposes — what each data area unlocks and its threshold --
const PURPOSES = [
  {
    id: 'active-window', label: 'Learned daily schedule', kind: 'app.active',
    minEventsPerUser: 15, minDays: 3, minUsers: 1,
    unlock: 'World Time auto-fills your awake window; ntfy sends at times you\'re actually around.',
  },
  {
    id: 'session-rhythm', label: 'Session rhythm', kind: 'session.start',
    minEventsPerUser: 8, minDays: 3, minUsers: 1,
    unlock: 'Session-length patterns — digest timing, "welcome back" summaries, streak detection.',
  },
  {
    id: 'feature-map', label: 'Feature adoption map', kind: 'app.page',
    minEventsPerUser: 15, minDays: 2, minUsers: 1,
    unlock: 'Re-order navigation by what users actually open; surface hidden features users miss.',
  },
  {
    id: 'widget-tuning', label: 'Widget personalization', kind: 'widget.use',
    minEventsPerUser: 6, minDays: 2, minUsers: 1,
    unlock: 'Auto-order dashboard widgets by usage; suggest widgets the user never opened.',
  },
  {
    id: 'error-watch', label: 'Error correlation', kind: 'api.error',
    minEvents: 5, global: true,
    unlock: 'Bug reports pre-filled with the exact action that caused each API failure.',
  },
  {
    id: 'beta-cohort', label: 'Beta cohort analytics', kind: '*',
    minBetaUsers: 3,
    unlock: 'Release-impact comparisons — did the new feature actually get used after deploy?',
  },
  {
    id: 'search-tuning', label: 'Search & MDL tuning', kind: 'search.query',
    minEventsPerUser: 5, minUsers: 1,
    unlock: 'Search suggestions ranked by real queries; feeds MDL which terms need learning.',
  },
  {
    id: 'weekly-deals', label: 'Weekly ads personalization', kind: 'deal.view',
    minEventsPerUser: 5, minUsers: 1,
    unlock: 'Rank local weekly-ads by the stores/categories each user actually looks at.',
  },
];

// Progress per purpose — pct, status (collecting|warming|ready), usersReady,
// eventsSoFar, plus the admin-enabled flag stored in learning_settings.unlocks.
// audience: 'all' | 'admin' | 'beta' — scoped via a users join (works on
// schemas that predate the actor_role column).
const purposeProgress = async (days = 30, audience = 'all') => {
  const roleCond = audience === 'admin' ? 'AND u.is_admin'
                 : audience === 'beta' ? 'AND u.is_beta_tester'
                 : '';
  const [kindAgg, perUser, betaUsers, perUserKind, settings] = await Promise.all([
    db.query(
      `SELECT e.kind, COUNT(*)::int AS events, COUNT(DISTINCT e.user_id)::int AS users
       FROM user_learning_events e JOIN users u ON u.id = e.user_id
       WHERE e.created_at >= NOW() - ($1::int * INTERVAL '1 day') ${roleCond}
       GROUP BY e.kind`,
      [days]
    ),
    db.query(
      `SELECT e.user_id, COUNT(*)::int AS events,
              COUNT(DISTINCT e.created_at::date)::int AS days_active
       FROM user_learning_events e JOIN users u ON u.id = e.user_id
       WHERE e.created_at >= NOW() - ($1::int * INTERVAL '1 day') ${roleCond}
       GROUP BY e.user_id`,
      [days]
    ),
    db.query(
      `SELECT e.user_id, COUNT(*)::int AS events
       FROM user_learning_events e JOIN users u ON u.id = e.user_id
       WHERE u.is_beta_tester AND e.created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY e.user_id`,
      [days]
    ),
    db.query(
      `SELECT e.user_id, e.kind, COUNT(*)::int AS events,
              COUNT(DISTINCT e.created_at::date)::int AS days_active
       FROM user_learning_events e JOIN users u ON u.id = e.user_id
       WHERE e.created_at >= NOW() - ($1::int * INTERVAL '1 day') ${roleCond}
       GROUP BY e.user_id, e.kind`,
      [days]
    ),
    db.query('SELECT unlocks FROM learning_settings WHERE id = TRUE'),
  ]);
  const unlocks = settings.rows[0]?.unlocks || {};
  const byKind = Object.fromEntries(kindAgg.rows.map((r) => [r.kind, r]));
  const userRows = perUser.rows;

  return PURPOSES.map((p) => {
    const enabled = unlocks[p.id]?.enabled === true;
    const notified = unlocks[p.id]?.notified === true;
    let usersReady = 0;
    let eventsSoFar = 0;
    const totalUsers = userRows.length;
    if (p.global) {
      eventsSoFar = byKind[p.kind]?.events || 0;
      const pct = Math.min(100, Math.round((eventsSoFar / (p.minEvents || 1)) * 100));
      const status = pct >= 100 ? 'ready' : pct >= 40 ? 'warming' : 'collecting';
      return { ...p, pct, status, usersReady, eventsSoFar, totalUsers, enabled, notified };
    }
    if (p.id === 'beta-cohort') {
      usersReady = betaUsers.rows.length;
      eventsSoFar = betaUsers.rows.reduce((n, r) => n + r.events, 0);
      const pct = Math.min(100, Math.round((usersReady / (p.minBetaUsers || 1)) * 100));
      return { ...p, pct, status: pct >= 100 ? 'ready' : pct >= 40 ? 'warming' : 'collecting',
        usersReady, eventsSoFar, totalUsers, enabled, notified };
    }
    const kindRows = perUserKind.rows.filter((r) => r.kind === p.kind);
    eventsSoFar = kindRows.reduce((n, r) => n + r.events, 0);
    usersReady = kindRows.filter((r) =>
      r.events >= (p.minEventsPerUser || 1) && r.days_active >= (p.minDays || 1)
    ).length;
    const target = Math.max(p.minUsers || 1, 1);
    const pct = Math.min(100, Math.round((usersReady / target) * 100));
    return { ...p, pct, status: pct >= 100 ? 'ready' : pct >= 40 ? 'warming' : 'collecting',
      usersReady, eventsSoFar, totalUsers, enabled, notified };
  });
};

// Weekly retention cohorts from the rollup table — week a user first had
// events vs the share still active each following week, plus new/returning
// counts per week. Falls back to raw events when rollups are empty.
const retentionCohorts = async (weeks = 8) => {
  const daily = await db.query(
    `SELECT day, user_id FROM user_learning_daily
     WHERE day >= CURRENT_DATE - ($1::int * INTERVAL '1 week')
     GROUP BY day, user_id`,
    [weeks]
  );
  let rows = daily.rows;
  if (!rows.length) {
    const raw = await db.query(
      `SELECT created_at::date AS day, user_id FROM user_learning_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 week')
       GROUP BY day, user_id`,
      [weeks]
    );
    rows = raw.rows;
  }
  const weekOf = (d) => {
    const t = new Date(d);
    t.setHours(0, 0, 0, 0);
    t.setDate(t.getDate() - t.getDay());
    return t.toISOString().slice(0, 10);
  };
  const firstWeek = new Map();
  const activeByWeek = new Map();
  for (const r of rows) {
    const w = weekOf(r.day);
    const fw = firstWeek.get(r.user_id);
    if (!fw || w < fw) firstWeek.set(r.user_id, w);
    const set = activeByWeek.get(w) || new Set();
    set.add(r.user_id);
    activeByWeek.set(w, set);
  }
  const weekList = [...activeByWeek.keys()].sort();
  const perWeek = weekList.map((w) => {
    const active = activeByWeek.get(w);
    const fresh = [...active].filter((u) => firstWeek.get(u) === w).length;
    return { week: w, active: active.size, newUsers: fresh, returning: active.size - fresh };
  });
  // Retention curve: of users first seen in week0, % active in each later week.
  const curve = weekList.slice(0, -1).map((w0, i) => {
    const cohort = [...activeByWeek.get(w0)].filter((u) => firstWeek.get(u) === w0);
    if (!cohort.length) return null;
    const later = weekList.slice(i + 1).map((w) => ({
      week: w,
      pct: Math.round((cohort.filter((u) => activeByWeek.get(w).has(u)).length / cohort.length) * 100),
    }));
    return { cohortWeek: w0, size: cohort.length, later };
  }).filter(Boolean);
  return { perWeek, curve };
};

// Data quality — coverage, payload richness, noise. Helps the admin trust
// (or distrust) what the digest is telling them.
const dataQuality = async (days = 14) => {
  const [perDay, payloadStats, kindMix, totals] = await Promise.all([
    db.query(
      `SELECT created_at::date AS day, COUNT(*)::int AS events,
              COUNT(DISTINCT user_id)::int AS users
       FROM user_learning_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY day ORDER BY day`,
      [days]
    ),
    db.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE data = '{}'::jsonb)::int AS empty,
              COUNT(*) FILTER (WHERE data ? '_truncated')::int AS truncated
       FROM user_learning_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')`,
      [days]
    ),
    db.query(
      `SELECT kind, COUNT(*)::int AS events FROM user_learning_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY kind ORDER BY events DESC LIMIT 12`,
      [days]
    ),
    db.query('SELECT COUNT(*)::int AS rows_total, COUNT(DISTINCT user_id)::int AS users_total FROM user_learning_events'),
  ]);
  const ps = payloadStats.rows[0] || {};
  return {
    perDay: perDay.rows,
    payload: {
      total: ps.total || 0,
      emptyPct: ps.total ? Math.round((ps.empty / ps.total) * 100) : 0,
      truncatedPct: ps.total ? Math.round((ps.truncated / ps.total) * 100) : 0,
    },
    kindMix: kindMix.rows,
    totals: totals.rows[0],
  };
};

// Per-user digest — data maturity card for the admin drill-in: sessions,
// avg length, top features, which purposes this user is feeding.
const userDigest = async (userId, days = 30) => {
  const [sess, kinds, profile] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*) FILTER (WHERE kind = 'session.start')::int AS starts,
         COALESCE(AVG(NULLIF((data->>'durMin')::numeric, 0)) FILTER (WHERE kind = 'session.end'), 0)::int AS avg_min,
         COUNT(*) FILTER (WHERE kind = 'session.end')::int AS ends
       FROM user_learning_events
       WHERE user_id = $1 AND created_at >= NOW() - ($2::int * INTERVAL '1 day')`,
      [userId, days]
    ),
    db.query(
      `SELECT kind, COUNT(*)::int AS events,
              COUNT(DISTINCT created_at::date)::int AS days_active
       FROM user_learning_events
       WHERE user_id = $1 AND created_at >= NOW() - ($2::int * INTERVAL '1 day')
       GROUP BY kind ORDER BY events DESC`,
      [userId, days]
    ),
    insightsForUser(userId, days),
  ]);
  const byKind = new Map(kinds.rows.map((r) => [r.kind, r]));
  const contributing = PURPOSES.filter((p) => {
    if (p.global || p.id === 'beta-cohort') return false;
    const r = byKind.get(p.kind);
    return r && r.events >= (p.minEventsPerUser || 1) && r.days_active >= (p.minDays || 1);
  }).map((p) => p.id);
  return {
    sessions: sess.rows[0],
    topKinds: kinds.rows.slice(0, 8),
    contributing,
    activeWindow: profile.activeWindow,
    firstSeen: profile.firstSeen,
    lastSeen: profile.lastSeen,
    totalEvents: profile.events,
  };
};

// Insights report — data-derived, plain-language recommendations: widget UX
// friction, adoption leaders (premium candidates), low-engagement flags.
const insightsReport = async (days = 30) => {
  const [widgets, kindAgg, userCounts] = await Promise.all([
    db.query(
      `SELECT data->>'widget' AS widget, data->>'action' AS action, COUNT(*)::int AS c,
              COUNT(DISTINCT user_id)::int AS users
       FROM user_learning_events
       WHERE kind = 'widget.use' AND created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY 1, 2`,
      [days]
    ),
    db.query(
      `SELECT kind, COUNT(*)::int AS events, COUNT(DISTINCT user_id)::int AS users
       FROM user_learning_events WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY kind`,
      [days]
    ),
    db.query(
      `SELECT COUNT(DISTINCT user_id)::int AS total_users,
              COUNT(DISTINCT user_id) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS week_users
       FROM user_learning_events`
    ),
  ]);

  // Widget UX — per widget action counts.
  const wx = new Map();
  for (const r of widgets.rows) {
    if (!r.widget) continue;
    const w = wx.get(r.widget) || { widget: r.widget, users: 0, opens: 0, saves: 0, moves: 0, hides: 0, events: 0 };
    w.users = Math.max(w.users, r.users);
    w.events += r.c;
    if (r.action === 'open' || r.action === 'settings.open') w.opens += r.c;
    else if (r.action === 'save' || r.action === 'settings.save') w.saves += r.c;
    else if (r.action === 'move') w.moves += r.c;
    else if (r.action === 'hide') w.hides += r.c;
    wx.set(r.widget, w);
  }
  const widgetRows = [...wx.values()].sort((a, b) => b.events - a.events);
  const widgetSignals = [];
  widgetRows.forEach((w) => {
    if (w.moves >= Math.max(5, w.opens * 0.5)) {
      widgetSignals.push(`"${w.widget}" is moved frequently (${w.moves} moves) — its default position may be wrong`);
    }
    if (w.hides > w.opens * 0.5 && w.hides >= 3) {
      widgetSignals.push(`"${w.widget}" gets hidden often (${w.hides} hides) — consider a better default or onboarding`);
    }
    if (w.opens === 0 && w.events < 3) {
      widgetSignals.push(`"${w.widget}" barely touched — users may not know it exists`);
    }
  });

  // Adoption — per kind: users share + engagement depth (events per user).
  const totalUsers = Math.max(userCounts.rows[0]?.total_users || 1, 1);
  const adoption = kindAgg.rows
    .filter((r) => !['app.active', 'session.start', 'session.end'].includes(r.kind))
    .map((r) => ({
      kind: r.kind,
      events: r.events,
      users: r.users,
      adoptionPct: Math.round((r.users / totalUsers) * 100),
      depth: Math.round((r.events / Math.max(r.users, 1)) * 10) / 10,
    }))
    .sort((a, b) => (b.adoptionPct * b.depth) - (a.adoptionPct * a.depth));

  const premiumCandidates = adoption
    .filter((r) => r.adoptionPct >= 60 && r.depth >= 10 && r.users >= 3)
    .slice(0, 4)
    .map((r) => `${r.kind} — ${r.adoptionPct}% of users, ${r.depth} events/user`);
  const needsWork = adoption
    .filter((r) => r.adoptionPct < 20 && r.events < totalUsers * 2)
    .slice(0, 4)
    .map((r) => `${r.kind} — only ${r.adoptionPct}% adoption`);

  const recommendations = [
    ...widgetSignals,
    ...premiumCandidates.map((s) => `High engagement: ${s} — premium-tier candidate`),
    ...needsWork.map((s) => `Low adoption: ${s} — improve discoverability or cut`),
  ];

  return {
    widgets: widgetRows,
    widgetSignals,
    adoption,
    premiumCandidates,
    needsWork,
    recommendations,
    totals: userCounts.rows[0],
  };
};

module.exports = {
  insightsForUser, isUserProbablyActive, activeWindowFromHours,
  PURPOSES, purposeProgress, retentionCohorts, dataQuality, userDigest, insightsReport,
};
