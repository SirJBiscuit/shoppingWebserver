const express = require('express');
const router = express.Router();


const db = require('../database/db');
const { authenticateToken, isAdmin } = require('../middleware/auth');
const { requireFeature } = require('../middleware/featureAccess');

const ntfy = require('../services/ntfyService');
// Feature flag gate — see services/featureFlags.js (state lifecycle + overrides)
router.use(authenticateToken, requireFeature('ntfy_notifications'));


// Notification types a user can toggle. Anything missing counts as ON.
const USER_TYPES = ['expiry', 'feature_release', 'broadcast'];
// Alert types the admin topic can receive.
const ADMIN_TYPES = ['changelog', 'beta_signup', 'beta_feedback', 'downtime'];

const cleanTypes = (obj, allowed) => {
  const out = {};
  if (obj && typeof obj === 'object') {
    for (const k of allowed) {
      if (typeof obj[k] === 'boolean') out[k] = obj[k];
    }
  }
  return out;
};

// ============ USER ============

// GET /api/ntfy/settings — current user's ntfy config (defaults if unset)
router.get('/settings', authenticateToken, async (req, res) => {
  try {
    const s = await ntfy.getUserSettings(req.user.id);
    res.json({
      topic: s?.topic || '',
      enabled: s?.enabled === true,
      types: s?.types || {},
      availableTypes: USER_TYPES,
    });
  } catch (error) {
    console.error('Error loading ntfy settings:', error);
    res.status(500).json({ error: 'Failed to load ntfy settings' });
  }
});

// PUT /api/ntfy/settings — save topic / enabled / per-type toggles
router.put('/settings', authenticateToken, async (req, res) => {
  try {
    const { topic = '', enabled = false, types = {} } = req.body;
    // Normalize through the service sanitizer — pasting the ntfy app's
    // subscription URL ("https://ntfy.sh/mytopic") stores just "mytopic".
    const raw = typeof topic === 'string' ? topic.trim() : '';
    const safeTopic = ntfy.sanitizeTopic(raw) || '';
    if (raw && !safeTopic) {
      return res.status(400).json({ error: 'Topic may only contain letters, numbers, dashes and underscores' });
    }

    const clean = JSON.stringify(cleanTypes(types, USER_TYPES));
    try {
      const result = await db.query(
        `INSERT INTO ntfy_user_settings (user_id, topic, enabled, types, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           topic = EXCLUDED.topic,
           enabled = EXCLUDED.enabled,
           types = EXCLUDED.types,
           updated_at = NOW()
         RETURNING topic, enabled, types`,
        [req.user.id, safeTopic, enabled === true, clean]
      );
      return res.json(result.rows[0]);
    } catch (inner) {
      // 42P10: prod table exists but user_id has no unique constraint
      // (partial migration) — UPDATE-then-INSERT works without it.
      if (inner.code !== '42P10') throw inner;
      const upd = await db.query(
        'UPDATE ntfy_user_settings SET topic=$2, enabled=$3, types=$4, updated_at=NOW() WHERE user_id=$1 RETURNING topic, enabled, types',
        [req.user.id, safeTopic, enabled === true, clean]
      );
      if (upd.rows.length > 0) return res.json(upd.rows[0]);
      const ins = await db.query(
        'INSERT INTO ntfy_user_settings (user_id, topic, enabled, types, updated_at) VALUES ($1,$2,$3,$4,NOW()) RETURNING topic, enabled, types',
        [req.user.id, safeTopic, enabled === true, clean]
      );
      return res.json(ins.rows[0]);
    }
  } catch (error) {
    console.error('Error saving ntfy settings:', error);
    res.status(500).json({ error: 'Failed to save ntfy settings' });
  }
});

// GET /api/ntfy/recent — this user's last 25 pushes (feed for the floating panel)
router.get('/recent', authenticateToken, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, type, title, message, delivered, sent_at
       FROM ntfy_notifications
       WHERE user_id = $1
       ORDER BY sent_at DESC
       LIMIT 25`,
      [req.user.id]
    );
    res.json(rows);
  } catch (error) {
    console.error('Error loading ntfy history:', error);
    // The log table may predate migration 099 on this DB — an empty feed
    // must not break the panel.
    res.json([]);
  }
});

// POST /api/ntfy/test — send a test ping to the user's own topic
router.post('/test', authenticateToken, async (req, res) => {
  try {
    const s = await ntfy.getUserSettings(req.user.id);
    if (!s?.topic) return res.status(400).json({ error: 'Save a topic first' });
    const r = await ntfy.publishResult(s.topic, 'Listzy test 🎉', 'Push notifications are working!', { tags: 'tada', priority: 4 });
    await ntfy.logSend(req.user.id, 'test', 'Listzy test 🎉', 'Push notifications are working!', r.ok);
    if (!r.ok) return res.status(502).json({ error: r.error || 'Could not reach ntfy', topic: s.topic });
    res.json({ success: true });
  } catch (error) {
    console.error('Error sending ntfy test:', error);
    res.status(500).json({ error: 'Failed to send test' });
  }
});

// ============ ADMIN ============

// GET /api/ntfy/admin/settings
router.get('/admin/settings', authenticateToken, isAdmin, async (_req, res) => {
  try {
    const s = await ntfy.getAdminSettings();
    res.json({
      topic: s?.topic || '',
      enabled: s?.enabled === true,
      types: s?.types || {},
      availableTypes: ADMIN_TYPES,
    });
  } catch (error) {
    console.error('Error loading admin ntfy settings:', error);
    res.status(500).json({ error: 'Failed to load admin ntfy settings' });
  }
});

// PUT /api/ntfy/admin/settings
router.put('/admin/settings', authenticateToken, isAdmin, async (req, res) => {
  try {
    const { topic = '', enabled = false, types = {} } = req.body;
    // Normalize through the service sanitizer — pasting the ntfy app's
    // subscription URL ("https://ntfy.sh/mytopic") stores just "mytopic".
    const raw = typeof topic === 'string' ? topic.trim() : '';
    const safeTopic = ntfy.sanitizeTopic(raw) || '';
    if (raw && !safeTopic) {
      return res.status(400).json({ error: 'Topic may only contain letters, numbers, dashes and underscores' });
    }

    const result = await db.query(
      `INSERT INTO ntfy_admin_settings (id, topic, enabled, types, updated_at)
       VALUES (1, $1, $2, $3, NOW())
       ON CONFLICT (id) DO UPDATE SET
         topic = EXCLUDED.topic,
         enabled = EXCLUDED.enabled,
         types = EXCLUDED.types,
         updated_at = NOW()
       RETURNING topic, enabled, types`,
      [safeTopic, enabled === true, JSON.stringify(cleanTypes(types, ADMIN_TYPES))]
    );
    // Mirror to the mounted repo dir so watchdog.sh can alert on downtime
    // even when the backend/DB themselves are the thing that's down.
    const row = result.rows[0];
    ntfy.writeWatchdogFile(row.topic, row.enabled, row.types).catch(() => {});
    res.json(row);
  } catch (error) {
    console.error('Error saving admin ntfy settings:', error);
    res.status(500).json({ error: 'Failed to save admin ntfy settings' });
  }
});

// GET /api/ntfy/admin/diag — why aren't user pushes arriving? Reports the
// schema health + reachability facts the "user pushes broken" debug needs.
router.get('/admin/diag', authenticateToken, isAdmin, async (_req, res) => {
  const diag = { checks: {} };
  try {
    const table = await db.query(
      "SELECT to_regclass('public.ntfy_user_settings') AS t"
    );
    diag.checks.userTableExists = table.rows[0].t !== null;

    const uniq = await db.query(
      `SELECT COUNT(*)::int AS c FROM pg_index i
        JOIN pg_class t ON t.oid = i.indrelid
       WHERE t.relname = 'ntfy_user_settings' AND i.indisunique`
    ).catch(() => ({ rows: [{ c: 0 }] }));
    diag.checks.uniqueConstraintOnUserId = uniq.rows[0].c > 0;

    const cols = await db.query(
      `SELECT column_name, data_type FROM information_schema.columns
        WHERE table_name = 'ntfy_user_settings'`
    ).catch(() => ({ rows: [] }));
    diag.checks.columns = cols.rows;

    const counts = await db.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE enabled AND topic <> '')::int AS reachable,
              COUNT(*) FILTER (WHERE enabled AND topic <> ''
                AND EXISTS (SELECT 1 FROM users u WHERE u.id = s.user_id AND u.is_beta_tester))::int AS reachable_beta
         FROM ntfy_user_settings s`
    ).catch(() => ({ rows: [{ total: null, reachable: null, reachable_beta: null }] }));
    diag.checks.userRows = counts.rows[0];

    const recent = await db.query(
      `SELECT scope, type, delivered, COUNT(*)::int AS c, MAX(sent_at) AS last
         FROM ntfy_notifications GROUP BY scope, type, delivered ORDER BY last DESC LIMIT 15`
    ).catch(() => ({ rows: [] }));
    diag.checks.recentSends = recent.rows;

    diag.healthy = diag.checks.userTableExists && diag.checks.uniqueConstraintOnUserId;
    res.json(diag);
  } catch (error) {
    console.error('ntfy diag failed:', error);
    res.status(500).json({ error: 'Diagnostics failed', partial: diag });
  }
});

// POST /api/ntfy/admin/test — ping the admin topic
router.post('/admin/test', authenticateToken, isAdmin, async (_req, res) => {
  try {
    const s = await ntfy.getAdminSettings();
    if (!s?.topic) return res.status(400).json({ error: 'Save an admin topic first' });
    const ok = await ntfy.publish(s.topic, 'Listzy admin test 🛡️', 'Admin alerts are working!', { tags: 'shield', priority: 4 });
    if (!ok) return res.status(502).json({ error: 'Could not reach ntfy — check the topic name' });
    res.json({ success: true });
  } catch (error) {
    console.error('Error sending admin ntfy test:', error);
    res.status(500).json({ error: 'Failed to send test' });
  }
});

module.exports = router;
