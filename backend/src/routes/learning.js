const express = require('express');
const db = require('../database/db');
const { authenticateToken, isAdmin } = require('../middleware/auth');
const { insightsForUser } = require('../services/learningInsights');

const router = express.Router();
router.use(authenticateToken);

const KIND_RE = /^[a-z0-9][a-z0-9._-]{0,39}$/;

// ============================================================================
// User learning DataStorage — event-sourced behavioral analytics store.
// Clients append events; the service aggregates learned patterns and exposes
// admin-only usage analytics for users, beta testers, widgets and features.
// ============================================================================

const loadSettings = async () => {
  const r = await db.query(
    `SELECT enabled, disabled_kinds, retention_days, collect_payloads,
            sample_rate, track_admins, track_beta, track_users
     FROM learning_settings WHERE id = TRUE`
  );
  return r.rows[0] || {
    enabled: true, disabled_kinds: [], retention_days: 90, collect_payloads: true,
    sample_rate: 100, track_admins: true, track_beta: true, track_users: true,
  };
};

// Admin audit trail — every settings change / data purge is recorded.
const audit = async (adminId, action, detail = {}) => {
  try {
    await db.query(
      'INSERT INTO learning_admin_audit (admin_id, action, detail) VALUES ($1, $2, $3)',
      [adminId, action, JSON.stringify(detail)]
    );
  } catch { /* auditing must never break the action it records */ }
};

const kindParams = (req) => {
  const clauses = [];
  const params = [];
  const kind = String(req.query.kind || '');
  const userId = parseInt(req.query.userId, 10);
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
  if (kind) {
    if (!KIND_RE.test(kind)) return { error: 'Invalid kind' };
    params.push(kind); clauses.push(`e.kind = $${params.length}`);
  }
  if (Number.isInteger(userId) && userId > 0) {
    params.push(userId); clauses.push(`e.user_id = $${params.length}`);
  }
  params.push(days); clauses.push(`e.created_at >= NOW() - ($${params.length}::int * INTERVAL '1 day')`);
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
};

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

// ---- Ingestion hardening — learning must never degrade the app -----------
// Per-user sliding-window limit: bursts beyond this shed passive kinds first,
// then drop entirely. Global limit protects the DB when many beta testers are
// online. Retention sweeps are throttled to ~hourly per user instead of
// running a DELETE on every single event POST.
const PASSIVE_KINDS = new Set(['app.active', 'session.start', 'session.end', 'app.page']);
const PER_USER_PER_MIN = 240;
const GLOBAL_PER_MIN = 20000;
const MAX_PAYLOAD_BYTES = 2048;
const userWindow = new Map();   // userId -> { count, resetAt }
let globalWindow = { count: 0, resetAt: 0 };
const retentionAt = new Map();  // userId -> last sweep timestamp

const windowHit = (map, key, limit) => {
  const now = Date.now();
  const b = map.get(key) || { count: 0, resetAt: now + 60000 };
  if (now > b.resetAt) { b.count = 0; b.resetAt = now + 60000; }
  b.count += 1;
  map.set(key, b);
  return b.count;
};

// Prune limiter maps periodically so they can't grow unbounded.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of userWindow) if (now > v.resetAt + 60000) userWindow.delete(k);
  for (const [k, v] of retentionAt) if (now > v + 86400000) retentionAt.delete(k);
}, 300000).unref();

const capPayload = (data) => {
  if (typeof data !== 'object' || data === null) return {};
  const s = JSON.stringify(data);
  return s.length > MAX_PAYLOAD_BYTES ? { _truncated: true } : data;
};

// POST /api/learning/events — append a batch of events
router.post('/events', async (req, res) => {
  try {
    const settings = await loadSettings();
    if (!settings.enabled) return res.json({ stored: 0, disabled: true });

    // Rate limits before any heavier work.
    const userHits = windowHit(userWindow, req.user.id, PER_USER_PER_MIN);
    const globalHits = windowHit(globalWindow, 'g', GLOBAL_PER_MIN);
    if (userHits > PER_USER_PER_MIN * 2 || globalHits > GLOBAL_PER_MIN * 2) {
      return res.json({ stored: 0, limited: true });
    }
    const shedPassive = userHits > PER_USER_PER_MIN || globalHits > GLOBAL_PER_MIN;

    // Per-user opt-out + per-group tracking gates + deterministic sampling.
    const u = await db.query(
      `SELECT u.is_admin, u.is_beta_tester, COALESCE(p.opted_out, FALSE) AS opted_out
       FROM users u LEFT JOIN user_learning_prefs p ON p.user_id = u.id
       WHERE u.id = $1`,
      [req.user.id]
    );
    const row = u.rows[0] || {};
    if (row.opted_out) return res.json({ stored: 0, optedOut: true });
    if (row.is_admin && !settings.track_admins) return res.json({ stored: 0, gated: 'admins' });
    if (row.is_beta_tester && !settings.track_beta) return res.json({ stored: 0, gated: 'beta' });
    if (!row.is_admin && !row.is_beta_tester && !settings.track_users) return res.json({ stored: 0, gated: 'users' });
    const rate = Math.min(Math.max(Number(settings.sample_rate) || 100, 1), 100);
    if ((req.user.id % 100) >= rate) return res.json({ stored: 0, sampled: true });

    const disabled = new Set(settings.disabled_kinds || []);
    const list = Array.isArray(req.body?.events) ? req.body.events.slice(0, 50) : [];
    const tz = typeof req.body?.tz === 'string' ? req.body.tz.slice(0, 64) : null;
    const rows = list
      .filter((e) => KIND_RE.test(String(e?.kind || '')) && !disabled.has(e.kind)
        && !(shedPassive && PASSIVE_KINDS.has(e.kind)))
      .map((e) => [
        req.user.id,
        e.kind,
        JSON.stringify(settings.collect_payloads !== false ? capPayload(e.data) : {}),
        tz,
      ]);
    if (!rows.length) return res.json({ stored: 0 });

    await db.query(
      `INSERT INTO user_learning_events (user_id, kind, data, client_tz)
       SELECT * FROM UNNEST($1::int[], $2::text[], $3::jsonb[], $4::text[])`,
      [rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2]), rows.map((r) => r[3])]
    );
    // Retention sweep throttled to ~hourly per user, not per request.
    if (Date.now() - (retentionAt.get(req.user.id) || 0) > 3600000) {
      retentionAt.set(req.user.id, Date.now());
      await db.query(
        "DELETE FROM user_learning_events WHERE user_id = $1 AND created_at < NOW() - ($2::int * INTERVAL '1 day')",
        [req.user.id, Math.min(Math.max(Number(settings.retention_days) || 90, 1), 365)]
      );
    }
    res.json({ stored: rows.length, shed: shedPassive || undefined });
  } catch (error) {
    console.error('Learning event store failed:', error);
    res.status(500).json({ error: 'Failed to store events' });
  }
});

// GET /api/learning/summary — learned patterns per event kind for current user
router.get('/summary', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT kind, data, client_tz, created_at
       FROM user_learning_events
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 3000`,
      [req.user.id]
    );

    const byKind = new Map();
    for (const row of result.rows) {
      let k = byKind.get(row.kind);
      if (!k) {
        k = { kind: row.kind, count: 0, firstSeen: row.created_at, lastSeen: row.created_at, hours: {}, days: {} };
        byKind.set(row.kind, k);
      }
      k.count += 1;
      if (row.created_at < k.firstSeen) k.firstSeen = row.created_at;
      if (row.created_at > k.lastSeen) k.lastSeen = row.created_at;
      const part = localParts(row.created_at, row.client_tz);
      k.hours[part.hour] = (k.hours[part.hour] || 0) + 1;
      k.days[part.day] = (k.days[part.day] || 0) + 1;
    }
    res.json([...byKind.values()]);
  } catch (error) {
    console.error('Learning summary failed:', error);
    res.status(500).json({ error: 'Failed to load summary' });
  }
});

// GET /api/learning/events?kind=x&limit=n — raw recent events for current user
router.get('/events', async (req, res) => {
  try {
    const kind = String(req.query.kind || '');
    if (!KIND_RE.test(kind)) return res.status(400).json({ error: 'Invalid kind' });
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const result = await db.query(
      'SELECT id, kind, data, client_tz, created_at FROM user_learning_events WHERE user_id = $1 AND kind = $2 ORDER BY created_at DESC LIMIT $3',
      [req.user.id, kind, limit]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Learning events fetch failed:', error);
    res.status(500).json({ error: 'Failed to load events' });
  }
});

// DELETE /api/learning/events?kind=x — clear current user's learned data
router.delete('/events', async (req, res) => {
  try {
    const kind = String(req.query.kind || '');
    const result = kind
      ? (KIND_RE.test(kind)
        ? await db.query('DELETE FROM user_learning_events WHERE user_id = $1 AND kind = $2', [req.user.id, kind])
        : { rowCount: 0 })
      : await db.query('DELETE FROM user_learning_events WHERE user_id = $1', [req.user.id]);
    res.json({ deleted: result.rowCount });
  } catch (error) {
    console.error('Learning events delete failed:', error);
    res.status(500).json({ error: 'Failed to delete events' });
  }
});

// GET /api/learning/preferences — current user's tracking preference
router.get('/preferences', async (req, res) => {
  try {
    const r = await db.query('SELECT opted_out FROM user_learning_prefs WHERE user_id = $1', [req.user.id]);
    res.json({ optedOut: r.rows[0]?.opted_out === true });
  } catch {
    res.status(500).json({ error: 'Failed to load preferences' });
  }
});

// PUT /api/learning/preferences { optedOut } — per-user tracking opt-out
router.put('/preferences', async (req, res) => {
  try {
    const optedOut = req.body?.optedOut === true;
    await db.query(
      `INSERT INTO user_learning_prefs (user_id, opted_out, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET opted_out = $2, updated_at = NOW()`,
      [req.user.id, optedOut]
    );
    res.json({ optedOut });
  } catch {
    res.status(500).json({ error: 'Failed to save preferences' });
  }
});

// GET /api/learning/insights — learned profile for the current user.
// Other frontend features (World Time, suggestions, schedulers) consume
// this; backend handlers can require services/learningInsights directly.
router.get('/insights', async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    res.json(await insightsForUser(req.user.id, days));
  } catch {
    res.status(500).json({ error: 'Failed to load insights' });
  }
});

// ============================================================================
// Admin analytics + controls
// ============================================================================

router.get('/admin/settings', isAdmin, async (_req, res) => {
  try {
    res.json(await loadSettings());
  } catch (error) {
    console.error('Learning settings fetch failed:', error);
    res.status(500).json({ error: 'Failed to load settings' });
  }
});

router.put('/admin/settings', isAdmin, async (req, res) => {
  try {
    const enabled = req.body?.enabled !== false;
    const disabledKinds = (Array.isArray(req.body?.disabledKinds) ? req.body.disabledKinds : [])
      .map(String).filter((k) => KIND_RE.test(k)).slice(0, 100);
    const retentionDays = Math.min(Math.max(parseInt(req.body?.retentionDays, 10) || 90, 1), 365);
    const collectPayloads = req.body?.collectPayloads !== false;
    const sampleRate = Math.min(Math.max(parseInt(req.body?.sampleRate, 10) || 100, 1), 100);
    const trackAdmins = req.body?.trackAdmins !== false;
    const trackBeta = req.body?.trackBeta !== false;
    const trackUsers = req.body?.trackUsers !== false;
    await db.query(
      `UPDATE learning_settings
       SET enabled = $1, disabled_kinds = $2, retention_days = $3, collect_payloads = $4,
           sample_rate = $5, track_admins = $6, track_beta = $7, track_users = $8, updated_at = NOW()
       WHERE id = TRUE`,
      [enabled, disabledKinds, retentionDays, collectPayloads, sampleRate, trackAdmins, trackBeta, trackUsers]
    );
    await audit(req.user.id, 'settings.update', {
      enabled, disabledKinds, retentionDays, collectPayloads, sampleRate, trackAdmins, trackBeta, trackUsers,
    });
    res.json(await loadSettings());
  } catch (error) {
    console.error('Learning settings save failed:', error);
    res.status(500).json({ error: 'Failed to save settings' });
  }
});

router.get('/admin/summary', isAdmin, async (req, res) => {
  try {
    const filter = kindParams(req);
    if (filter.error) return res.status(400).json({ error: filter.error });
    const result = await db.query(
      `SELECT e.user_id, u.username, u.is_admin, u.is_beta_tester,
              e.kind, e.data, e.client_tz, e.created_at
       FROM user_learning_events e
       JOIN users u ON u.id = e.user_id
       ${filter.where}
       ORDER BY e.created_at DESC
       LIMIT 5000`,
      filter.params
    );
    const byKey = new Map();
    for (const row of result.rows) {
      const key = `${row.user_id}:${row.kind}`;
      let k = byKey.get(key);
      if (!k) {
        k = {
          userId: row.user_id, username: row.username, isAdmin: row.is_admin, isBetaTester: row.is_beta_tester,
          kind: row.kind, count: 0, firstSeen: row.created_at, lastSeen: row.created_at, hours: {}, days: {}
        };
        byKey.set(key, k);
      }
      k.count += 1;
      if (row.created_at < k.firstSeen) k.firstSeen = row.created_at;
      if (row.created_at > k.lastSeen) k.lastSeen = row.created_at;
      const part = localParts(row.created_at, row.client_tz);
      k.hours[part.hour] = (k.hours[part.hour] || 0) + 1;
      k.days[part.day] = (k.days[part.day] || 0) + 1;
    }
    res.json([...byKey.values()]);
  } catch (error) {
    console.error('Admin learning summary failed:', error);
    res.status(500).json({ error: 'Failed to load analytics' });
  }
});

router.get('/admin/events', isAdmin, async (req, res) => {
  try {
    const filter = kindParams(req);
    if (filter.error) return res.status(400).json({ error: filter.error });
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 300);
    filter.params.push(limit);
    const result = await db.query(
      `SELECT e.id, e.user_id, u.username, u.is_admin, u.is_beta_tester,
              e.kind, e.data, e.client_tz, e.created_at
       FROM user_learning_events e
       JOIN users u ON u.id = e.user_id
       ${filter.where}
       ORDER BY e.created_at DESC
       LIMIT $${filter.params.length}`,
      filter.params
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Admin learning events failed:', error);
    res.status(500).json({ error: 'Failed to load events' });
  }
});

// GET /api/learning/admin/funnel — standard shopping usage funnel
router.get('/admin/funnel', isAdmin, async (req, res) => {
  try {
    const filter = kindParams(req);
    if (filter.error) return res.status(400).json({ error: filter.error });
    const result = await db.query(
      `SELECT e.user_id, e.kind, e.data
       FROM user_learning_events e
       JOIN users u ON u.id = e.user_id
       ${filter.where}
       ORDER BY e.created_at ASC
       LIMIT 10000`,
      filter.params
    );
    const stages = [
      { id: 'app', label: 'Opened app', match: (r) => r.kind === 'app.page' },
      { id: 'dashboard', label: 'Dashboard', match: (r) => r.kind === 'app.page' && ['/', '/dashboard'].includes(r.data?.path) },
      { id: 'recipes', label: 'Recipes', match: (r) => r.kind === 'app.page' && r.data?.path === '/recipes' },
      { id: 'unpack', label: 'Unpack / staging', match: (r) => r.kind === 'app.page' && r.data?.path === '/staging' },
      { id: 'inventory', label: 'Home inventory', match: (r) => r.kind === 'app.page' && ['/pantry', '/pantry-new-v2'].includes(r.data?.path) },
      { id: 'beta', label: 'Beta viewer action', match: (r) => r.kind === 'ui.click' && String(r.data?.target || '').startsWith('beta.') },
    ];
    const out = stages.map((s) => ({ ...s, users: new Set(), events: 0 }));
    for (const row of result.rows) {
      for (const stage of out) {
        if (stage.match(row)) {
          stage.users.add(row.user_id);
          stage.events += 1;
        }
      }
    }
    let previousUsers = null;
    res.json(out.map((stage) => {
      const userCount = stage.users.size;
      const conversion = previousUsers === null ? 100 : (previousUsers ? Math.round((userCount / previousUsers) * 100) : 0);
      previousUsers = userCount;
      return { id: stage.id, label: stage.label, users: userCount, events: stage.events, conversion };
    }));
  } catch (error) {
    console.error('Admin learning funnel failed:', error);
    res.status(500).json({ error: 'Failed to load funnel' });
  }
});

// GET /api/learning/admin/widgets — widget usage by widget/action/user
router.get('/admin/widgets', isAdmin, async (req, res) => {
  try {
    const filter = kindParams(req);
    if (filter.error) return res.status(400).json({ error: filter.error });
    const result = await db.query(
      `SELECT e.user_id, u.username, e.data, e.created_at
       FROM user_learning_events e
       JOIN users u ON u.id = e.user_id
       ${filter.where ? `${filter.where} AND` : 'WHERE'} e.kind = 'widget.use'
       ORDER BY e.created_at DESC
       LIMIT 5000`,
      filter.params
    );
    const byKey = new Map();
    for (const row of result.rows) {
      const widgetId = String(row.data?.widgetId || 'unknown');
      const action = String(row.data?.action || 'unknown');
      const key = `${widgetId}:${action}`;
      let k = byKey.get(key);
      if (!k) {
        k = { widgetId, action, count: 0, users: new Set(), lastSeen: row.created_at };
        byKey.set(key, k);
      }
      k.count += 1;
      k.users.add(row.username);
      if (row.created_at > k.lastSeen) k.lastSeen = row.created_at;
    }
    res.json([...byKey.values()]
      .map(({ users, ...r }) => ({ ...r, users: users.size, userNames: [...users].slice(0, 8) }))
      .sort((a, b) => b.count - a.count));
  } catch (error) {
    console.error('Admin widget analytics failed:', error);
    res.status(500).json({ error: 'Failed to load widget analytics' });
  }
});

// GET /api/learning/admin/errors — API errors with the immediately preceding action
router.get('/admin/errors', isAdmin, async (req, res) => {
  try {
    const filter = kindParams(req);
    if (filter.error) return res.status(400).json({ error: filter.error });
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    filter.params.push(limit);
    const result = await db.query(
      `SELECT e.id, e.user_id, u.username, u.is_beta_tester, e.data, e.created_at,
              prev.kind AS previous_kind, prev.data AS previous_data, prev.created_at AS previous_at
       FROM user_learning_events e
       JOIN users u ON u.id = e.user_id
       LEFT JOIN LATERAL (
         SELECT p.kind, p.data, p.created_at
         FROM user_learning_events p
         WHERE p.user_id = e.user_id
           AND p.created_at <= e.created_at
           AND p.kind <> 'api.error'
         ORDER BY p.created_at DESC
         LIMIT 1
       ) prev ON TRUE
       ${filter.where ? `${filter.where} AND` : 'WHERE'} e.kind = 'api.error'
       ORDER BY e.created_at DESC
       LIMIT $${filter.params.length}`,
      filter.params
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Admin error correlation failed:', error);
    res.status(500).json({ error: 'Failed to load error analytics' });
  }
});

// GET /api/learning/admin/heatmap?days=30&group=all|beta|admin|user
// — 7×24 activity grid in each user's own timezone.
router.get('/admin/heatmap', isAdmin, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const group = String(req.query.group || 'all');
    if (!['all', 'beta', 'admin', 'user'].includes(group)) return res.status(400).json({ error: 'Invalid group' });
    const userId = parseInt(req.query.userId, 10);
    const result = await db.query(
      `SELECT e.client_tz, e.created_at
       FROM user_learning_events e JOIN users u ON u.id = e.user_id
       WHERE e.created_at >= NOW() - ($1::int * INTERVAL '1 day')
         AND ($2::text = 'all'
              OR ($2 = 'beta' AND u.is_beta_tester)
              OR ($2 = 'admin' AND u.is_admin)
              OR ($2 = 'user' AND NOT u.is_admin AND NOT u.is_beta_tester))
         AND ($3::int IS NULL OR e.user_id = $3)
       LIMIT 20000`,
      [days, group, Number.isInteger(userId) && userId > 0 ? userId : null]
    );
    const counts = new Map();
    for (const row of result.rows) {
      const part = localParts(row.created_at, row.client_tz);
      const key = `${Number(part.day)}-${Number(part.hour)}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const grid = Array.from({ length: 7 }, (_, d) =>
      Array.from({ length: 24 }, (_, h) => counts.get(`${d}-${h}`) || 0));
    res.json({ grid, peak: Math.max(0, ...counts.values()), events: result.rows.length });
  } catch (error) {
    console.error('Admin heatmap failed:', error);
    res.status(500).json({ error: 'Failed to load heatmap' });
  }
});

// GET /api/learning/admin/audit — who changed tracking settings / purged data
router.get('/admin/audit', isAdmin, async (_req, res) => {
  try {
    const result = await db.query(
      `SELECT a.id, a.action, a.detail, a.created_at, u.username
       FROM learning_admin_audit a LEFT JOIN users u ON u.id = a.admin_id
       ORDER BY a.created_at DESC LIMIT 100`
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ error: 'Failed to load audit log' });
  }
});

// GET /api/learning/admin/daily?days=14 — per-day activity trend
router.get('/admin/daily', isAdmin, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 14, 1), 90);
    const result = await db.query(
      `SELECT created_at::date AS day, COUNT(*)::int AS events,
              COUNT(DISTINCT user_id)::int AS users
       FROM user_learning_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY day ORDER BY day`,
      [days]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Admin daily trend failed:', error);
    res.status(500).json({ error: 'Failed to load daily trend' });
  }
});

// GET /api/learning/admin/progress — what each data area will unlock and how
// close we are. Each purpose declares its threshold; status is
// collecting → warming → ready.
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

router.get('/admin/progress', isAdmin, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const [kindAgg, perUser, betaUsers] = await Promise.all([
      db.query(
        `SELECT kind, COUNT(*)::int AS events, COUNT(DISTINCT user_id)::int AS users
         FROM user_learning_events WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
         GROUP BY kind`,
        [days]
      ),
      db.query(
        `SELECT user_id, COUNT(*)::int AS events,
                COUNT(DISTINCT created_at::date)::int AS days_active
         FROM user_learning_events WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
         GROUP BY user_id`,
        [days]
      ),
      db.query(
        `SELECT e.user_id, COUNT(*)::int AS events
         FROM user_learning_events e JOIN users u ON u.id = e.user_id
         WHERE u.is_beta_tester AND e.created_at >= NOW() - ($1::int * INTERVAL '1 day')
         GROUP BY e.user_id`,
        [days]
      ),
    ]);
    const byKind = Object.fromEntries(kindAgg.rows.map((r) => [r.kind, r]));
    const userRows = perUser.rows;
    // Per-kind per-user counts for thresholds that need them.
    const perUserKind = await db.query(
      `SELECT user_id, kind, COUNT(*)::int AS events,
              COUNT(DISTINCT created_at::date)::int AS days_active
       FROM user_learning_events WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY user_id, kind`,
      [days]
    );

    const out = PURPOSES.map((p) => {
      let usersReady = 0;
      let eventsSoFar = 0;
      const totalUsers = userRows.length;
      if (p.global) {
        eventsSoFar = byKind[p.kind]?.events || 0;
        const pct = Math.min(100, Math.round((eventsSoFar / (p.minEvents || 1)) * 100));
        const status = pct >= 100 ? 'ready' : pct >= 40 ? 'warming' : 'collecting';
        return { ...p, pct, status, usersReady, eventsSoFar, totalUsers };
      }
      if (p.id === 'beta-cohort') {
        usersReady = betaUsers.rows.length;
        eventsSoFar = betaUsers.rows.reduce((n, r) => n + r.events, 0);
        const pct = Math.min(100, Math.round((usersReady / (p.minBetaUsers || 1)) * 100));
        return { ...p, pct, status: pct >= 100 ? 'ready' : pct >= 40 ? 'warming' : 'collecting', usersReady, eventsSoFar, totalUsers };
      }
      const kindRows = perUserKind.rows.filter((r) => r.kind === p.kind);
      eventsSoFar = kindRows.reduce((n, r) => n + r.events, 0);
      usersReady = kindRows.filter((r) =>
        r.events >= (p.minEventsPerUser || 1) && r.days_active >= (p.minDays || 1)
      ).length;
      const target = Math.max(p.minUsers || 1, 1);
      const pct = Math.min(100, Math.round((usersReady / target) * 100));
      return { ...p, pct, status: pct >= 100 ? 'ready' : pct >= 40 ? 'warming' : 'collecting', usersReady, eventsSoFar, totalUsers };
    });
    res.json(out);
  } catch (error) {
    console.error('Admin progress failed:', error);
    res.status(500).json({ error: 'Failed to load progress' });
  }
});

// GET /api/learning/admin/mdl-cross — usage-learning ↔ MDL vocabulary
// correlation: who teaches MDL, how adopted their terms are, global stats.
router.get('/admin/mdl-cross', isAdmin, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const [users, topTerms, totals] = await Promise.all([
      db.query(
        `SELECT u.id, u.username, u.is_beta_tester, u.is_admin,
                COUNT(DISTINCT e.id)::int AS events,
                (SELECT COUNT(*) FROM mdl_custom_terms t WHERE t.created_by = u.id)::int AS terms_taught,
                (SELECT COUNT(*) FROM mdl_custom_terms t WHERE t.created_by = u.id AND t.status = 'approved')::int AS terms_approved,
                (SELECT COALESCE(SUM(usage_count), 0) FROM mdl_custom_terms t WHERE t.created_by = u.id)::int AS term_uses
         FROM users u
         LEFT JOIN user_learning_events e ON e.user_id = u.id
           AND e.created_at >= NOW() - ($1::int * INTERVAL '1 day')
         GROUP BY u.id, u.username, u.is_beta_tester, u.is_admin
         HAVING COUNT(DISTINCT e.id) > 0
            OR EXISTS (SELECT 1 FROM mdl_custom_terms t WHERE t.created_by = u.id)
         ORDER BY events DESC LIMIT 50`,
        [days]
      ),
      db.query(
        `SELECT kind, term, status, usage_count, last_seen_at
         FROM mdl_custom_terms ORDER BY usage_count DESC LIMIT 12`
      ),
      db.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
                COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
                COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected,
                COALESCE(SUM(usage_count), 0)::int AS total_uses
         FROM mdl_custom_terms`
      ),
    ]);
    res.json({ users: users.rows, topTerms: topTerms.rows, totals: totals.rows[0] });
  } catch (error) {
    console.error('Admin MDL cross failed:', error);
    res.status(500).json({ error: 'Failed to load MDL correlation' });
  }
});

// GET /api/learning/admin/insights/:userId — learned profile for any user
router.get('/admin/insights/:userId', isAdmin, async (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isInteger(userId)) return res.status(400).json({ error: 'Invalid user' });
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    res.json(await insightsForUser(userId, days));
  } catch {
    res.status(500).json({ error: 'Failed to load insights' });
  }
});

router.delete('/admin/events', isAdmin, async (req, res) => {
  try {
    const clauses = [];
    const params = [];
    const kind = String(req.query.kind || '');
    const userId = parseInt(req.query.userId, 10);
    if (kind) {
      if (!KIND_RE.test(kind)) return res.status(400).json({ error: 'Invalid kind' });
      params.push(kind); clauses.push(`kind = $${params.length}`);
    }
    if (Number.isInteger(userId) && userId > 0) {
      params.push(userId); clauses.push(`user_id = $${params.length}`);
    }
    if (!clauses.length) return res.status(400).json({ error: 'userId or kind is required' });
    const result = await db.query(`DELETE FROM user_learning_events WHERE ${clauses.join(' AND ')}`, params);
    await audit(req.user.id, 'events.delete', { kind: kind || null, userId: Number.isInteger(userId) ? userId : null, deleted: result.rowCount });
    res.json({ deleted: result.rowCount });
  } catch (error) {
    console.error('Admin learning delete failed:', error);
    res.status(500).json({ error: 'Failed to delete events' });
  }
});

module.exports = router;
