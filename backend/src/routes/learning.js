const express = require('express');
const db = require('../database/db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

const KIND_RE = /^[a-z0-9][a-z0-9._-]{0,39}$/;

// ============================================================================
// User learning DataStorage — event-sourced behavioral analytics store.
// Clients append events; the service aggregates learned patterns and exposes
// admin-only usage analytics for users, beta testers, widgets and features.
// ============================================================================

const loadSettings = async () => {
  const r = await db.query('SELECT enabled, disabled_kinds FROM learning_settings WHERE id = TRUE');
  return r.rows[0] || { enabled: true, disabled_kinds: [] };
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

// POST /api/learning/events — append a batch of events
router.post('/events', async (req, res) => {
  try {
    const settings = await loadSettings();
    if (!settings.enabled) return res.json({ stored: 0, disabled: true });

    const disabled = new Set(settings.disabled_kinds || []);
    const list = Array.isArray(req.body?.events) ? req.body.events.slice(0, 50) : [];
    const tz = typeof req.body?.tz === 'string' ? req.body.tz.slice(0, 64) : null;
    const rows = list
      .filter((e) => KIND_RE.test(String(e?.kind || '')) && !disabled.has(e.kind))
      .map((e) => [req.user.id, e.kind, JSON.stringify(typeof e.data === 'object' && e.data !== null ? e.data : {}), tz]);
    if (!rows.length) return res.json({ stored: 0 });

    await db.query(
      `INSERT INTO user_learning_events (user_id, kind, data, client_tz)
       SELECT * FROM UNNEST($1::int[], $2::text[], $3::jsonb[], $4::text[])`,
      [rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2]), rows.map((r) => r[3])]
    );
    await db.query("DELETE FROM user_learning_events WHERE user_id = $1 AND created_at < NOW() - INTERVAL '90 days'", [req.user.id]);
    res.json({ stored: rows.length });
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
    await db.query(
      `UPDATE learning_settings SET enabled = $1, disabled_kinds = $2, updated_at = NOW() WHERE id = TRUE`,
      [enabled, disabledKinds]
    );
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
    res.json({ deleted: result.rowCount });
  } catch (error) {
    console.error('Admin learning delete failed:', error);
    res.status(500).json({ error: 'Failed to delete events' });
  }
});

module.exports = router;
