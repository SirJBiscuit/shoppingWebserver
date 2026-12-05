const express = require('express');
const db = require('../database/db');
const { authenticateToken, isAdmin } = require('../middleware/auth');
const insights = require('../services/learningInsights');
const { insightsForUser } = insights;
const rollup = require('../services/learningRollup');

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
const globalWindow = new Map(); // 'g' -> { count, resetAt }
const retentionAt = new Map();  // userId -> last sweep timestamp
let hasActorRole;               // undefined = not yet checked (migration 141)

const windowHit = (map, key) => {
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

// Health counters — surfaced by GET /admin/health so admins can see the
// guardrails working.
const ingestStats = { startedAt: Date.now(), windowStart: Date.now(), stored: 0, shed: 0, dropped: 0, totalStored: 0 };
const ingestHit = (field, n = 1) => {
  if (Date.now() - ingestStats.windowStart > 60000) {
    ingestStats.windowStart = Date.now();
    ingestStats.stored = 0; ingestStats.shed = 0; ingestStats.dropped = 0;
  }
  if (field === 'stored') ingestStats.stored += n;
  else if (field === 'shed') ingestStats.shed += n;
  else ingestStats.dropped += n;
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
      ingestHit('dropped');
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
    // Stamp the audience at write time — role changes later don't rewrite
    // history, and digest queries read it without a users join.
    const role = row.is_admin ? 'admin' : row.is_beta_tester ? 'beta' : 'user';
    const rows = list
      .filter((e) => KIND_RE.test(String(e?.kind || '')) && !disabled.has(e.kind)
        && !(shedPassive && PASSIVE_KINDS.has(e.kind)))
      .map((e) => {
        if (shedPassive) ingestHit('shed');
        return [
          req.user.id,
          e.kind,
          JSON.stringify(settings.collect_payloads !== false ? capPayload(e.data) : {}),
          tz,
          role,
        ];
      });
    if (!rows.length) return res.json({ stored: 0, shed: shedPassive || undefined });
    ingestHit('stored', rows.length);
    ingestStats.totalStored += rows.length;

    // actor_role arrives with migration 141 — on an older schema fall back
    // to the 4-column insert so events never drop.
    if (hasActorRole === undefined) {
      const c = await db.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_name = 'user_learning_events' AND column_name = 'actor_role'`
      );
      hasActorRole = c.rows.length > 0;
    }
    if (hasActorRole) {
      await db.query(
        `INSERT INTO user_learning_events (user_id, kind, data, client_tz, actor_role)
         SELECT * FROM UNNEST($1::int[], $2::text[], $3::jsonb[], $4::text[], $5::text[])`,
        [rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2]), rows.map((r) => r[3]), rows.map((r) => r[4])]
      );
    } else {
      await db.query(
        `INSERT INTO user_learning_events (user_id, kind, data, client_tz)
         SELECT * FROM UNNEST($1::int[], $2::text[], $3::jsonb[], $4::text[])`,
        [rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2]), rows.map((r) => r[3])]
      );
    }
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
// close we are. Thresholds live in learningInsights.PURPOSES (shared with the
// rollup scheduler's unlock watcher).
router.get('/admin/progress', isAdmin, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const audience = ['admin', 'beta', 'all'].includes(req.query.audience) ? req.query.audience : 'all';
    res.json(await insights.purposeProgress(days, audience));
  } catch (error) {
    console.error('Admin progress failed:', error);
    res.status(500).json({ error: 'Failed to load progress' });
  }
});

// ==================== unlocks — the enabled flags the app acts on =========

// GET /unlocks — which capability purposes are switched on (any signed-in
// user; admin sets them via PUT /admin/unlocks/:id). The app reads this to
// change real behavior — deal ranking, widget order, query chips, etc.
router.get('/unlocks', async (req, res) => {
  try {
    const s = await db.query('SELECT unlocks FROM learning_settings WHERE id = TRUE');
    const u = s.rows[0]?.unlocks || {};
    res.json({ enabled: Object.fromEntries(Object.entries(u).filter(([, v]) => v?.enabled === true).map(([k]) => [k, true])) });
  } catch {
    res.json({ enabled: {} });
  }
});

// GET /my-usage — the signed-in user's own aggregates; the concrete data
// each enabled unlock consumes (widget order, frequent queries, top pages,
// learned active window, session gap). Per-user only — no cross-user data.
router.get('/my-usage', async (req, res) => {
  const userId = req.user.userId || req.user.id;
  try {
    const [w, q, p, s, last, profile] = await Promise.all([
      db.query(
        `SELECT data->>'widgetId' AS id, COUNT(*)::int AS n FROM user_learning_events
         WHERE user_id = $1 AND kind = 'widget.use' AND created_at >= NOW() - INTERVAL '30 days'
         GROUP BY 1`, [userId]
      ),
      db.query(
        `SELECT data->>'q' AS q, COUNT(*)::int AS n FROM user_learning_events
         WHERE user_id = $1 AND kind = 'search.query' AND created_at >= NOW() - INTERVAL '30 days'
         GROUP BY 1 ORDER BY n DESC LIMIT 15`, [userId]
      ),
      db.query(
        `SELECT data->>'path' AS path, COUNT(*)::int AS n FROM user_learning_events
         WHERE user_id = $1 AND kind = 'app.page' AND created_at >= NOW() - INTERVAL '30 days'
         GROUP BY 1`, [userId]
      ),
      db.query(
        `SELECT COUNT(*)::int AS n FROM user_learning_events
         WHERE user_id = $1 AND kind = 'session.start' AND created_at >= NOW() - INTERVAL '30 days'`, [userId]
      ),
      db.query('SELECT MAX(created_at) AS t FROM user_learning_events WHERE user_id = $1', [userId]),
      insightsForUser(userId, 14),
    ]);
    res.json({
      widgets: Object.fromEntries(w.rows.map((r) => [r.id, r.n])),
      queries: q.rows.filter((r) => r.q),
      pages: Object.fromEntries(p.rows.map((r) => [r.path, r.n])),
      sessions30d: s.rows[0]?.n || 0,
      lastSeen: last.rows[0]?.t || null,
      activeWindow: profile.activeWindow || null,
    });
  } catch (error) {
    console.error('My-usage failed:', error);
    res.status(500).json({ error: 'Failed to load usage' });
  }
});

// ==================== adminMDL — audience-separated digest ====================

// GET /admin/digest — what admins do vs what beta testers do, side by side,
// plus computed suggestions (beta silence, ready unlocks, repeat moves).
router.get('/admin/digest', isAdmin, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const [aud, topAdmin, topBeta, repeats, variants, expAnswered, expPending] = await Promise.all([
      db.query(
        `SELECT CASE WHEN u.is_admin THEN 'admin' WHEN u.is_beta_tester THEN 'beta' ELSE 'user' END AS role,
                COUNT(*)::int AS events_30d,
                COUNT(*) FILTER (WHERE e.created_at >= NOW() - INTERVAL '7 days')::int AS events_7d,
                COUNT(DISTINCT e.user_id)::int AS users,
                MAX(e.created_at) AS last_seen
         FROM user_learning_events e JOIN users u ON u.id = e.user_id
         WHERE e.created_at >= NOW() - ($1::int * INTERVAL '1 day')
         GROUP BY 1`, [days]
      ),
      db.query(
        `SELECT e.kind, COUNT(*)::int AS n FROM user_learning_events e
         JOIN users u ON u.id = e.user_id AND u.is_admin
         WHERE e.created_at >= NOW() - INTERVAL '30 days'
         GROUP BY e.kind ORDER BY n DESC LIMIT 8`
      ),
      db.query(
        `SELECT e.kind, COUNT(*)::int AS n FROM user_learning_events e
         JOIN users u ON u.id = e.user_id AND u.is_beta_tester
         WHERE e.created_at >= NOW() - INTERVAL '30 days'
         GROUP BY e.kind ORDER BY n DESC LIMIT 8`
      ),
      // widgets the admin keeps repositioning — a "you keep moving this" hint
      db.query(
        `SELECT e.data->>'id' AS widget, COUNT(*)::int AS n FROM user_learning_events e
         JOIN users u ON u.id = e.user_id AND u.is_admin
         WHERE e.kind = 'widget.move' AND e.created_at >= NOW() - INTERVAL '30 days'
         GROUP BY 1 HAVING COUNT(*) >= 3 ORDER BY n DESC LIMIT 5`
      ),
      // layout-variant engagement — pick of the litter (tolerant: table may
      // not exist yet on partially-migrated prod)
      db.query(
        `SELECT name, page_path, favorite, preview_count, preview_seconds
         FROM admin_layout_variants
         ORDER BY favorite DESC, (preview_seconds + preview_count * 10) DESC LIMIT 3`
      ).catch(() => ({ rows: [] })),
      // Answered expectations — mined below into theme/hotspot hints
      // (tolerant: table may not exist yet on partially-migrated prod)
      db.query(
        `SELECT context, answer FROM admin_expectations
         WHERE status = 'answered' AND answer IS NOT NULL AND answer <> ''
         ORDER BY answered_at DESC NULLS LAST LIMIT 200`
      ).catch(() => ({ rows: [] })),
      db.query(
        `SELECT COUNT(*)::int AS n FROM admin_expectations WHERE status = 'pending'`
      ).catch(() => ({ rows: [{ n: 0 }] })),
    ]);

    const audiences = Object.fromEntries(['admin', 'beta', 'user'].map((r) => {
      const row = aud.rows.find((a) => a.role === r) || {};
      return [r, { users: row.users || 0, events7d: row.events_7d || 0, events30d: row.events_30d || 0, lastSeen: row.last_seen || null }];
    }));

    // Computed suggestions — the "tell the admin what the data says" layer.
    const hints = [];
    if (audiences.beta.events7d === 0) {
      hints.push({
        level: 'warn', id: 'beta-silence',
        title: 'No beta tester activity in 7 days',
        detail: 'Admin usage is carrying the learning model right now — admin-side insights and unlocks are the reliable signal until testers come back.',
      });
    }
    if (audiences.admin.events7d > 0 && topAdmin.rows[0]) {
      hints.push({
        level: 'info', id: 'admin-top-kind',
        title: `Your top action: ${topAdmin.rows[0].kind} (${topAdmin.rows[0].n}× / 30d)`,
        detail: 'This is what the system sees you doing most — features touching it are the highest-impact optimization targets.',
      });
    }
    repeats.rows.forEach((r) => {
      hints.push({
        level: 'suggest', id: `repeat-move-${r.widget}`,
        title: `You keep moving "${r.widget}" (${r.n}× / 30d)`,
        detail: 'Repeated repositioning usually means the default placement is wrong — consider locking it or making your layout a preset.',
      });
    });
    const bestVariant = variants.rows[0];
    if (bestVariant && variants.rows.length > 1) {
      hints.push({
        level: 'suggest', id: 'layout-winner',
        title: `Learning pick: layout "${bestVariant.name}"${bestVariant.favorite ? ' (your favorite)' : ''}`,
        detail: `Scored highest on ${bestVariant.page_path} — ${bestVariant.preview_count} previews · ${bestVariant.preview_seconds}s viewed. Favoriting a variant trains the recommendation.`,
      });
    }
    if (audiences.user.users > 0 && audiences.admin.events30d > 0) {
      hints.push({
        level: 'info', id: 'user-coverage',
        title: `${audiences.user.users} regular user${audiences.user.users === 1 ? '' : 's'} generating data`,
        detail: 'Non-beta traffic counts toward global purposes (error-watch, feature-map) but not the admin/beta pools.',
      });
    }

    // ---- Expectation mining — answered "what did you expect?" cards ----
    // Two angles: WHERE they cluster (same element attracts expectations =
    // confusing/dead spot) and WHAT the answers keep saying (repeated terms
    // = organic feature requests, straight from admin behavior).
    const expRows = expAnswered.rows;
    const pendingCount = expPending.rows[0]?.n || 0;

    const byElement = {};
    const tokens = {};
    const STOP = new Set(['that', 'this', 'with', 'have', 'would', 'could', 'should', 'there', 'when', 'what', 'from', 'them', 'they', 'some', 'into', 'were', 'been', 'more', 'like', 'just', 'about', 'button', 'click', 'able', 'want', 'wants', 'expect', 'expected', 'something', 'anything', 'here', 'make', 'open', 'show', 'feature']);
    expRows.forEach((row) => {
      const el = row.context?.element || row.context?.selector || null;
      const path = row.context?.path || null;
      if (el) {
        const k = String(el).toLowerCase();
        byElement[k] = byElement[k] || { label: el, n: 0, paths: new Set(), answers: [] };
        byElement[k].n += 1;
        if (path) byElement[k].paths.add(path);
        if (row.answer) byElement[k].answers.push(row.answer);
      }
      String(row.answer || '').toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
        .filter((w) => w.length >= 4 && !STOP.has(w))
        .forEach((w) => { tokens[w] = (tokens[w] || 0) + 1; });
    });

    Object.values(byElement)
      .filter((e) => e.n >= 2)
      .sort((a, b) => b.n - a.n)
      .slice(0, 3)
      .forEach((e) => {
        const snippet = e.answers[0] ? ` — e.g. "${String(e.answers[0]).slice(0, 80)}"` : '';
        hints.push({
          level: 'suggest', id: `expect-el-${e.label.slice(0, 24)}`,
          title: `"${e.label}" attracts expectations (${e.n}×)`,
          detail: `Same element keeps getting "what did you expect?" answers${e.paths.size ? ` on ${[...e.paths].slice(0, 2).join(', ')}` : ''}${snippet} — it's a confusing or promising spot.`,
        });
      });

    Object.entries(tokens)
      .filter(([, n]) => n >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .forEach(([word, n]) => {
        hints.push({
          level: 'info', id: `expect-theme-${word}`,
          title: `Expectation theme: "${word}" (${n} answers)`,
          detail: 'The same word keeps appearing in expectation answers — an organic feature request forming in the data.',
        });
      });

    if (pendingCount > 0) {
      hints.push({
        level: 'warn', id: 'expect-backlog',
        title: `${pendingCount} expectation${pendingCount === 1 ? '' : 's'} awaiting your answer`,
        detail: 'Unanswered cards can\'t feed the theme mining — answer or dismiss them in the expectations feed.',
      });
    }

    res.json({
      days, audiences,
      adminTopKinds: topAdmin.rows,
      betaTopKinds: topBeta.rows,
      repeatMoves: repeats.rows,
      expectationStats: { answered: expRows.length, pending: pendingCount },
      hints,
    });
  } catch (error) {
    console.error('Admin digest failed:', error);
    res.status(500).json({ error: 'Failed to build digest' });
  }
});

// ---- Goals — tasks the system tracks for the admin -----------------------

const seedGoals = async () => {
  const seed = [
    { title: 'Generate 100 admin learning events', detail: 'Just use the app — admin activity is the primary training source right now.', kind: '*', target: 100 },
    { title: 'Arrange your dashboard (10 widget moves)', detail: 'Moves teach the layout learner your preferred arrangement.', kind: 'widget.move', target: 10 },
    { title: 'Answer 3 expectation prompts', detail: '"What did you expect?" answers teach the system intent, not just clicks.', kind: 'expectation.answer', target: 3 },
  ];
  for (const g of seed) {
    await db.query(
      `INSERT INTO admin_learning_goals (title, detail, kind, target, seeded) VALUES ($1, $2, $3, $4, TRUE)
       ON CONFLICT DO NOTHING`, [g.title, g.detail, g.kind, g.target]
    );
  }
};

router.get('/admin/goals', isAdmin, async (_req, res) => {
  try {
    const existing = await db.query('SELECT COUNT(*)::int AS n FROM admin_learning_goals');
    if (existing.rows[0].n === 0) await seedGoals();
    const goals = await db.query(
      `SELECT g.*,
              COALESCE((SELECT COUNT(*) FROM user_learning_events e
                        JOIN users u ON u.id = e.user_id AND u.is_admin
                        WHERE (g.kind IS NULL OR g.kind = '*' OR e.kind = g.kind)
                          AND e.created_at >= g.created_at), 0)::int AS progress
       FROM admin_learning_goals g ORDER BY g.status = 'done', g.status = 'dismissed', g.created_at`
    );
    res.json({ goals: goals.rows.map((g) => ({ ...g, pct: g.target ? Math.min(100, Math.round((g.progress / g.target) * 100)) : 0 })) });
  } catch (error) {
    console.error('Goals fetch failed:', error);
    res.status(500).json({ error: 'Failed to load goals' });
  }
});

router.post('/admin/goals', isAdmin, async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim().slice(0, 200);
    if (!title) return res.status(400).json({ error: 'title required' });
    const r = await db.query(
      `INSERT INTO admin_learning_goals (title, detail, kind, target) VALUES ($1, $2, $3, $4) RETURNING *`,
      [title, String(req.body?.detail || '').slice(0, 500) || null,
       KIND_RE.test(req.body?.kind || '') ? req.body.kind : null,
       Math.min(Math.max(parseInt(req.body?.target, 10) || 1, 1), 100000)]
    );
    res.status(201).json(r.rows[0]);
  } catch (error) {
    console.error('Goal create failed:', error);
    res.status(500).json({ error: 'Failed to create goal' });
  }
});

router.patch('/admin/goals/:id', isAdmin, async (req, res) => {
  try {
    const status = ['active', 'done', 'dismissed'].includes(req.body?.status) ? req.body.status : null;
    if (!status) return res.status(400).json({ error: 'status must be active|done|dismissed' });
    const r = await db.query(
      `UPDATE admin_learning_goals SET status = $2, resolved_at = CASE WHEN $2 = 'active' THEN NULL ELSE NOW() END
       WHERE id = $1 RETURNING *`, [req.params.id, status]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Goal not found' });
    res.json(r.rows[0]);
  } catch (error) {
    console.error('Goal update failed:', error);
    res.status(500).json({ error: 'Failed to update goal' });
  }
});

// ---- Expectations — "what did you expect?" Q&A feed ----------------------

router.get('/admin/expectations', isAdmin, async (req, res) => {
  try {
    const status = ['pending', 'answered', 'dismissed', 'all'].includes(req.query.status) ? req.query.status : 'pending';
    const r = await db.query(
      `SELECT * FROM admin_expectations ${status === 'all' ? '' : 'WHERE status = $1'}
       ORDER BY asked_at DESC LIMIT 100`,
      status === 'all' ? [] : [status]
    );
    res.json({ expectations: r.rows });
  } catch (error) {
    console.error('Expectations fetch failed:', error);
    res.status(500).json({ error: 'Failed to load expectations' });
  }
});

router.post('/admin/expectations', isAdmin, async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || 'Did you expect something to happen here?').slice(0, 300);
    // One-shot suggestions (inspector's "expected a feature here") carry an
    // answer up front — store them pre-answered; detected prompts stay pending.
    const answer = String(req.body?.answer || '').trim().slice(0, 500) || null;
    const r = await db.query(
      `INSERT INTO admin_expectations (user_id, prompt, context, answer, status, answered_at)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $4 IS NULL THEN NULL ELSE NOW() END) RETURNING *`,
      [req.user.id, prompt, JSON.stringify(capPayload(req.body?.context)),
       answer, answer ? 'answered' : 'pending']
    );
    res.status(201).json(r.rows[0]);
  } catch (error) {
    console.error('Expectation create failed:', error);
    res.status(500).json({ error: 'Failed to record expectation' });
  }
});

router.patch('/admin/expectations/:id', isAdmin, async (req, res) => {
  try {
    const status = ['answered', 'dismissed'].includes(req.body?.status) ? req.body.status : 'answered';
    const r = await db.query(
      `UPDATE admin_expectations SET status = $2, answer = $3, answered_at = NOW()
       WHERE id = $1 AND user_id = $4 RETURNING *`,
      [req.params.id, status, String(req.body?.answer || '').slice(0, 500) || null, req.user.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Expectation not found' });
    // Answering is itself a learning event — the "expectation.answer" goal
    // kind tracks it alongside everything else.
    await db.query(
      `INSERT INTO user_learning_events (user_id, kind, data) VALUES ($1, 'expectation.answer', $2)`,
      [req.user.id, JSON.stringify({ expectationId: Number(req.params.id) })]
    ).catch(() => {});
    res.json(r.rows[0]);
  } catch (error) {
    console.error('Expectation update failed:', error);
    res.status(500).json({ error: 'Failed to update expectation' });
  }
});

// PUT /api/learning/admin/unlocks/:id — admin confirms enabling a ready
// capability (recorded in learning_settings.unlocks, audited).
router.put('/admin/unlocks/:id', isAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '');
    if (!insights.PURPOSES.some((p) => p.id === id)) {
      return res.status(400).json({ error: 'Unknown capability' });
    }
    const enabled = req.body?.enabled !== false;
    const s = await db.query('SELECT unlocks FROM learning_settings WHERE id = TRUE');
    const unlocks = new Map(Object.entries(s.rows[0]?.unlocks || {}));
    unlocks.set(id, { ...(unlocks.get(id) || {}), enabled, enabledAt: enabled ? new Date().toISOString() : null, enabledBy: req.user.id });
    await db.query('UPDATE learning_settings SET unlocks = $1 WHERE id = TRUE', [JSON.stringify(Object.fromEntries(unlocks))]);
    await audit(req.user.id, 'learning.unlock', { id, enabled });
    res.json({ id, enabled });
  } catch (error) {
    console.error('Unlock update failed:', error);
    res.status(500).json({ error: 'Failed to update unlock' });
  }
});

// GET /api/learning/admin/health — ingestion guardrails + rollup status +
// queue depth so admins can verify the system isn't hurting the app.
router.get('/admin/health', isAdmin, async (_req, res) => {
  try {
    const [events, queue] = await Promise.all([
      db.query(`SELECT COUNT(*)::int AS events, COUNT(DISTINCT user_id)::int AS users,
                       pg_total_relation_size('user_learning_events') AS bytes
                FROM user_learning_events`),
      db.query(`SELECT COUNT(*)::int AS pending FROM training_queue WHERE status = 'pending'`),
    ]);
    res.json({
      ingest: { ...ingestStats, uptimeMin: Math.round((Date.now() - ingestStats.startedAt) / 60000) },
      limits: { perUserPerMin: PER_USER_PER_MIN, globalPerMin: GLOBAL_PER_MIN, maxPayloadBytes: MAX_PAYLOAD_BYTES },
      rollup: rollup.getStatus(),
      table: events.rows[0],
      trainingQueuePending: queue.rows[0].pending,
    });
  } catch (error) {
    console.error('Learning health failed:', error);
    res.status(500).json({ error: 'Failed to load health' });
  }
});

// GET /api/learning/admin/retention — weekly new/returning + cohort curve
router.get('/admin/retention', isAdmin, async (_req, res) => {
  try {
    res.json(await insights.retentionCohorts(8));
  } catch (error) {
    console.error('Retention failed:', error);
    res.status(500).json({ error: 'Failed to load retention' });
  }
});

// GET /api/learning/admin/quality — coverage, payload richness, noise mix
router.get('/admin/quality', isAdmin, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 14, 1), 90);
    res.json(await insights.dataQuality(days));
  } catch (error) {
    console.error('Data quality failed:', error);
    res.status(500).json({ error: 'Failed to load quality' });
  }
});

// GET /api/learning/admin/user-digest/:userId — per-user data maturity card
router.get('/admin/user-digest/:userId', isAdmin, async (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isInteger(userId)) return res.status(400).json({ error: 'Invalid user' });
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    res.json(await insights.userDigest(userId, days));
  } catch (error) {
    console.error('User digest failed:', error);
    res.status(500).json({ error: 'Failed to load user digest' });
  }
});

// GET /api/learning/admin/insights-report — data-derived recommendations:
// widget UX friction, premium candidates, low-adoption flags.
router.get('/admin/insights-report', isAdmin, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    res.json(await insights.insightsReport(days));
  } catch (error) {
    console.error('Insights report failed:', error);
    res.status(500).json({ error: 'Failed to load insights report' });
  }
});

// POST /api/learning/admin/rollup/run — manual rebuild of daily rollups.
router.post('/admin/rollup/run', isAdmin, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.body?.days, 10) || 7, 1), 90);
    let rolled = 0;
    for (let i = days - 1; i >= 0; i -= 1) {
      const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      rolled += await rollup.rollupDay(day);
    }
    await audit(req.user.id, 'learning.rollup', { days, rolled });
    res.json({ rolled, days });
  } catch (error) {
    console.error('Manual rollup failed:', error);
    res.status(500).json({ error: 'Failed to run rollup' });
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
