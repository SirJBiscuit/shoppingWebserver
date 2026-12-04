const express = require('express');
const db = require('../database/db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// GET /api/element-controls/disabled — every authed user fetches this so the
// frontend guard knows which selectors to grey out + block. Cheap poll.
router.get('/disabled', async (_req, res) => {
  try {
    const r = await db.query(
      `SELECT id, selector, label, reason, created_at
       FROM admin_disabled_elements WHERE active = TRUE ORDER BY created_at DESC`
    );
    res.json({ elements: r.rows });
  } catch (error) {
    console.error('Disabled elements fetch failed:', error);
    res.status(500).json({ error: 'Failed to load disabled elements' });
  }
});

// GET /api/element-controls/admin/list — admin drawer: active + history.
router.get('/admin/list', isAdmin, async (_req, res) => {
  try {
    const r = await db.query(
      `SELECT e.*, u.username AS disabled_by_name
       FROM admin_disabled_elements e LEFT JOIN users u ON u.id = e.disabled_by
       ORDER BY e.active DESC, e.created_at DESC LIMIT 200`
    );
    res.json({ elements: r.rows });
  } catch (error) {
    console.error('Disabled elements list failed:', error);
    res.status(500).json({ error: 'Failed to load disabled elements' });
  }
});

// POST /api/element-controls/admin/disable {selector,label,reason}
// Idempotent per selector — disabling an already-disabled element returns
// the existing row instead of stacking duplicates.
router.post('/admin/disable', isAdmin, async (req, res) => {
  try {
    const selector = String(req.body?.selector || '').trim().slice(0, 500);
    if (!selector) return res.status(400).json({ error: 'selector required' });
    const label = String(req.body?.label || '').trim().slice(0, 300) || null;
    const reason = String(req.body?.reason || '').trim().slice(0, 300) || null;
    const r = await db.query(
      `INSERT INTO admin_disabled_elements (selector, label, reason, disabled_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (selector) WHERE active
       DO UPDATE SET label = EXCLUDED.label, reason = EXCLUDED.reason
       RETURNING *`,
      [selector, label, reason, req.user.id]
    );
    res.status(201).json(r.rows[0]);
  } catch (error) {
    console.error('Disable element failed:', error);
    res.status(500).json({ error: 'Failed to disable element' });
  }
});

// PATCH /api/element-controls/admin/:id {active:false} — re-enable.
router.patch('/admin/:id', isAdmin, async (req, res) => {
  try {
    const active = req.body?.active === true;
    const r = await db.query(
      `UPDATE admin_disabled_elements SET active = $2, enabled_at = CASE WHEN $2 THEN NULL ELSE NOW() END
       WHERE id = $1 RETURNING *`,
      [req.params.id, active]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json(r.rows[0]);
  } catch (error) {
    console.error('Element toggle failed:', error);
    res.status(500).json({ error: 'Failed to update element' });
  }
});

module.exports = router;
