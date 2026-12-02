const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { authenticateToken: auth, isAdmin } = require('../middleware/auth');
const { getUserLimits, TIER_HIERARCHY } = require('../middleware/featureAccess');
const ff = require('../services/featureFlags');
const { syncWikiFlags, REGISTRY } = require('../services/featureRegistry');

// Admin audit trail — same learning_admin_audit sink as the learning router.
const audit = async (adminId, action, detail = {}) => {
  try {
    await db.query(
      'INSERT INTO learning_admin_audit (admin_id, action, detail) VALUES ($1, $2, $3)',
      [adminId, action, JSON.stringify(detail)]
    );
  } catch { /* auditing must never break the action it records */ }
};

// ============= PUBLIC ROUTES =============

// Get all feature flags evaluated for the current user
router.get('/flags', auth, async (req, res) => {
  try {
    const { features, ctx } = await ff.featuresForUser(req.user.id);
    res.json({
      features,
      userTier: ctx?.tier || 'free',
      isGuest: ctx?.isGuest || false,
      isBetaTester: ctx?.isBeta || false,
      isAdmin: ctx?.isAdmin || false,
    });
  } catch (error) {
    console.error('Error fetching feature flags:', error);
    res.status(500).json({ error: 'Failed to fetch features' });
  }
});

// Check if a specific feature is available to the current user
router.get('/check/:featureKey', auth, async (req, res) => {
  try {
    const { featureKey } = req.params;
    const { features, ctx } = await ff.featuresForUser(req.user.id);
    const flag = features.find((f) => f.key === featureKey);
    if (!flag) return res.status(404).json({ error: 'Feature not found' });
    res.json({
      featureKey,
      isAvailable: flag.isAvailable,
      reason: flag.reason,
      state: flag.state,
      isPremium: flag.isPremium,
      userTier: ctx?.tier,
    });
  } catch (error) {
    console.error('Error checking feature:', error);
    res.status(500).json({ error: 'Failed to check feature' });
  }
});

// Get tier limits for current user
router.get('/limits', auth, async (req, res) => {
  try {
    const limits = await getUserLimits(req.user.id);

    const userResult = await db.query(
      'SELECT subscription_tier, is_guest FROM users WHERE id = $1',
      [req.user.id]
    );

    const user = userResult.rows[0];
    const tier = user?.is_guest ? 'guest' : (user?.subscription_tier || 'free');

    res.json({ tier, limits, isGuest: user?.is_guest || false });
  } catch (error) {
    console.error('Error fetching tier limits:', error);
    res.status(500).json({ error: 'Failed to fetch limits' });
  }
});

// ============= ADMIN ROUTES =============

// Admin: every flag with its overrides + evaluator metadata for the UI
router.get('/admin/all', auth, isAdmin, async (req, res) => {
  try {
    const flags = (await db.query(
      `SELECT * FROM feature_flags ORDER BY category, display_order, feature_name`
    )).rows;
    const overrides = (await db.query(
      `SELECT o.*, u.username AS target_username
         FROM feature_flag_overrides o
         LEFT JOIN users u ON o.target_type = 'user' AND u.id::text = o.target
        ORDER BY o.created_at DESC`
    ).catch(() => ({ rows: [] }))).rows;
    const byKey = new Map();
    for (const o of overrides) {
      const list = byKey.get(o.feature_key) || [];
      list.push(o);
      byKey.set(o.feature_key, list);
    }
    res.json({
      features: flags.map((f) => ({ ...f, overrides: byKey.get(f.feature_key) || [] })),
      meta: {
        states: ff.STATES,
        stateMeta: ff.STATE_META,
        groups: ff.GROUPS,
        tiers: Object.keys(TIER_HIERARCHY),
        registry: REGISTRY.length,
      },
    });
  } catch (error) {
    console.error('Error fetching all features:', error);
    res.status(500).json({ error: 'Failed to fetch features' });
  }
});

// Admin: create a flag (e.g. set up a new premium feature)
router.post('/admin/feature', auth, isAdmin, async (req, res) => {
  try {
    const { key, name, description, category, state, min_tier, is_premium, premium_config, wiki_key, notes, display_order } = req.body || {};
    if (!key || !name) return res.status(400).json({ error: 'key and name are required' });
    if (state && !ff.STATES.includes(state)) return res.status(400).json({ error: 'Invalid state' });
    const result = await db.query(
      `INSERT INTO feature_flags
         (feature_key, feature_name, description, category, state, min_tier, is_premium,
          premium_config, wiki_key, notes, display_order, is_enabled)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [key, name, description || null, category || 'core', state || 'live',
       min_tier || 'guest', is_premium === true, premium_config || {},
       wiki_key || null, notes || null, display_order || 0, (state || 'live') !== 'disabled']
    );
    await audit(req.user.id, 'feature.create', { key, state: state || 'live', is_premium: is_premium === true });
    res.json({ feature: result.rows[0] });
  } catch (error) {
    console.error('Error creating feature:', error);
    res.status(500).json({ error: 'Failed to create feature' });
  }
});

// Admin: update any flag field (state, premium setup, notes, wiki link, legacy gates)
router.put('/admin/feature/:key', auth, isAdmin, async (req, res) => {
  try {
    const { key } = req.params;
    // Destructure into a fixed-shape local object — only whitelisted fields
    // can ever reach the query builder (kills proto/bracket injection).
    const {
      feature_name, description, category, state, min_tier, display_order,
      hide_from_beta, admin_only, is_limbo, beta_default, is_enabled,
      is_premium, premium_config, wiki_key, notes, icon,
    } = req.body || {};
    const incoming = new Map(Object.entries({
      feature_name, description, category, state, min_tier, display_order,
      hide_from_beta, admin_only, is_limbo, beta_default, is_enabled,
      is_premium, premium_config, wiki_key, notes, icon,
    }).filter(([, v]) => v !== undefined));
    if (state !== undefined && !ff.STATES.includes(state)) {
      return res.status(400).json({ error: `Invalid state — use: ${ff.STATES.join(', ')}` });
    }
    const updates = [];
    const values = [];
    const changed = Object.fromEntries(incoming);
    let n = 1;
    for (const [col, val] of incoming) {
      updates.push(`${col} = $${n++}`);
      values.push(col === 'premium_config' ? (val || {}) : val);
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    updates.push('updated_at = CURRENT_TIMESTAMP');
    values.push(key);
    const result = await db.query(
      `UPDATE feature_flags SET ${updates.join(', ')} WHERE feature_key = $${n} RETURNING *`,
      values
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Feature not found' });
    await audit(req.user.id, 'feature.update', { key, changed });
    res.json({ feature: result.rows[0] });
  } catch (error) {
    console.error('Error updating feature:', error);
    res.status(500).json({ error: 'Failed to update feature' });
  }
});

// Admin: quick toggle — live ↔ disabled
router.post('/admin/toggle/:key', auth, isAdmin, async (req, res) => {
  try {
    const { key } = req.params;
    const result = await db.query(
      `UPDATE feature_flags
          SET state = CASE WHEN state = 'disabled' OR is_enabled = false THEN 'live' ELSE 'disabled' END,
              is_enabled = CASE WHEN state = 'disabled' OR is_enabled = false THEN true ELSE false END,
              updated_at = CURRENT_TIMESTAMP
        WHERE feature_key = $1 RETURNING *`,
      [key]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Feature not found' });
    await audit(req.user.id, 'feature.toggle', { key, state: result.rows[0].state });
    res.json({ feature: result.rows[0] });
  } catch (error) {
    console.error('Error toggling feature:', error);
    res.status(500).json({ error: 'Failed to toggle feature' });
  }
});

// Admin: list a flag's overrides (usernames resolved)
router.get('/admin/feature/:key/overrides', auth, isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT o.*, u.username AS target_username, a.username AS created_by_username
         FROM feature_flag_overrides o
         LEFT JOIN users u ON o.target_type = 'user' AND u.id::text = o.target
         LEFT JOIN users a ON a.id = o.created_by
        WHERE o.feature_key = $1 ORDER BY o.created_at DESC`,
      [req.params.key]
    );
    res.json({ overrides: result.rows });
  } catch (error) {
    console.error('Error fetching overrides:', error);
    res.status(500).json({ error: 'Failed to fetch overrides' });
  }
});

// Admin: add an override — user target accepts id or username
router.post('/admin/feature/:key/overrides', auth, isAdmin, async (req, res) => {
  try {
    const { key } = req.params;
    const { targetType, target, effect, reason } = req.body || {};
    if (!['user', 'group'].includes(targetType)) return res.status(400).json({ error: 'targetType must be user or group' });
    if (!['allow', 'deny'].includes(effect)) return res.status(400).json({ error: 'effect must be allow or deny' });
    let resolved = String(target || '').trim();
    let resolvedName = null;
    if (targetType === 'user') {
      const isId = /^\d+$/.test(resolved);
      const u = await db.query(
        isId ? 'SELECT id, username FROM users WHERE id = $1' : 'SELECT id, username FROM users WHERE username = $1',
        [isId ? parseInt(resolved, 10) : resolved]
      );
      if (u.rows.length === 0) return res.status(404).json({ error: `User "${target}" not found` });
      resolved = String(u.rows[0].id);
      resolvedName = u.rows[0].username;
    } else if (!ff.GROUPS.includes(resolved)) {
      return res.status(400).json({ error: `Unknown group — use: ${ff.GROUPS.join(', ')}` });
    }
    const result = await db.query(
      `INSERT INTO feature_flag_overrides (feature_key, target_type, target, effect, reason, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (feature_key, target_type, target)
       DO UPDATE SET effect = EXCLUDED.effect, reason = EXCLUDED.reason, created_by = EXCLUDED.created_by
       RETURNING *`,
      [key, targetType, resolved, effect, reason || null, req.user.id]
    );
    await audit(req.user.id, 'feature.override', { key, targetType, target: resolvedName || resolved, effect });
    res.json({ override: { ...result.rows[0], target_username: resolvedName } });
  } catch (error) {
    console.error('Error adding override:', error);
    res.status(500).json({ error: 'Failed to add override' });
  }
});

// Admin: remove an override
router.delete('/admin/override/:id', auth, isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      'DELETE FROM feature_flag_overrides WHERE id = $1 RETURNING feature_key, target_type, target, effect',
      [req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Override not found' });
    await audit(req.user.id, 'feature.override.remove', result.rows[0]);
    res.json({ success: true });
  } catch (error) {
    console.error('Error removing override:', error);
    res.status(500).json({ error: 'Failed to remove override' });
  }
});

// Admin: sync the wiki registry — every wiki entry gets a flag row
router.post('/admin/sync-wiki', auth, isAdmin, async (req, res) => {
  try {
    const result = await syncWikiFlags(db);
    await audit(req.user.id, 'feature.sync_wiki', result);
    res.json(result);
  } catch (error) {
    console.error('Error syncing wiki flags:', error);
    res.status(500).json({ error: 'Failed to sync wiki flags' });
  }
});

// Admin: username search for the override picker
router.get('/admin/user-search', auth, isAdmin, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ users: [] });
    const result = await db.query(
      `SELECT id, username, is_admin, is_beta_tester, subscription_tier, is_guest
         FROM users WHERE username ILIKE $1 ORDER BY username LIMIT 20`,
      [`%${q}%`]
    );
    res.json({ users: result.rows });
  } catch (error) {
    console.error('Error searching users:', error);
    res.status(500).json({ error: 'Failed to search users' });
  }
});

// Admin: Get all tier limits
router.get('/admin/limits', auth, isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM tier_limits ORDER BY tier_name, limit_key'
    );

    res.json({ limits: result.rows });
  } catch (error) {
    console.error('Error fetching tier limits:', error);
    res.status(500).json({ error: 'Failed to fetch limits' });
  }
});

// Admin: Update tier limit
router.put('/admin/limit/:id', auth, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { limit_value, description } = req.body;

    const result = await db.query(
      `UPDATE tier_limits 
       SET limit_value = $1,
           description = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *`,
      [limit_value, description, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Limit not found' });
    }

    await audit(req.user.id, 'feature.limit', { id: parseInt(id, 10), limit_value });
    res.json({ limit: result.rows[0] });
  } catch (error) {
    console.error('Error updating limit:', error);
    res.status(500).json({ error: 'Failed to update limit' });
  }
});

// Admin: Get all tier limits
router.get('/admin/limits/all', auth, isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM tier_limits ORDER BY tier_name, limit_key'
    );
    res.json({ limits: result.rows });
  } catch (error) {
    console.error('Error fetching all limits:', error);
    res.status(500).json({ error: 'Failed to fetch limits' });
  }
});

// Admin: Get all widgets
router.get('/admin/widgets', auth, isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM dashboard_widgets ORDER BY default_position'
    );

    res.json({ widgets: result.rows });
  } catch (error) {
    console.error('Error fetching widgets:', error);
    res.status(500).json({ error: 'Failed to fetch widgets' });
  }
});

// Admin: Update widget
router.put('/admin/widget/:id', auth, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { default_enabled, default_position, min_tier } = req.body;

    const updates = [];
    const values = [];
    let paramCount = 1;

    if (default_enabled !== undefined) {
      updates.push(`default_enabled = $${paramCount++}`);
      values.push(default_enabled);
    }
    if (default_position !== undefined) {
      updates.push(`default_position = $${paramCount++}`);
      values.push(default_position);
    }
    if (min_tier !== undefined) {
      updates.push(`min_tier = $${paramCount++}`);
      values.push(min_tier);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    updates.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(id);

    const result = await db.query(
      `UPDATE dashboard_widgets 
       SET ${updates.join(', ')}
       WHERE id = $${paramCount}
       RETURNING *`,
      values
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Widget not found' });
    }

    res.json({ widget: result.rows[0] });
  } catch (error) {
    console.error('Error updating widget:', error);
    res.status(500).json({ error: 'Failed to update widget' });
  }
});

// Admin: Get dashboard layouts for all tiers
router.get('/admin/layouts', auth, isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT tier_name, widget_id, position, enabled, settings
       FROM dashboard_layouts
       ORDER BY tier_name, position`
    );
    
    // Group by tier
    const layouts = {
      guest: [],
      free: [],
      premium: [],
      admin: []
    };
    
    result.rows.forEach(row => {
      if (layouts[row.tier_name]) {
        layouts[row.tier_name].push(row);
      }
    });
    
    res.json({ layouts });
  } catch (error) {
    console.error('Error fetching layouts:', error);
    res.status(500).json({ error: 'Failed to fetch layouts' });
  }
});

// Admin: Save dashboard layouts
router.post('/admin/layouts', auth, isAdmin, async (req, res) => {
  try {
    const { layouts } = req.body;
    
    // Clear existing layouts
    await db.query('DELETE FROM dashboard_layouts');
    
    // Insert new layouts
    for (const [tier, widgets] of Object.entries(layouts)) {
      for (const widget of widgets) {
        await db.query(
          `INSERT INTO dashboard_layouts (tier_name, widget_id, position, enabled, settings)
           VALUES ($1, $2, $3, $4, $5)`,
          [tier, widget.id, widget.position, widget.enabled, JSON.stringify(widget.settings || {})]
        );
      }
    }
    
    await audit(req.user.id, 'feature.layouts.save', {});
    res.json({ success: true });
  } catch (error) {
    console.error('Error saving layouts:', error);
    res.status(500).json({ error: 'Failed to save layouts' });
  }
});

module.exports = router;
