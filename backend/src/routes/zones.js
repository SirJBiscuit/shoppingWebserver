const express = require('express');
const db = require('../database/db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, isAdmin); // admin-only overlay — users never see zones

const COLORS = ['cyan', 'violet', 'amber', 'emerald', 'rose', 'blue', 'orange', 'fuchsia'];
const frac = (v) => Math.min(1, Math.max(0, Number(v) || 0));
const cleanRect = (r) => ({
  x: frac(r?.x), y: frac(r?.y),
  w: Math.min(1, Math.max(0.005, Number(r?.w) || 0.05)),
  h: Math.min(1, Math.max(0.005, Number(r?.h) || 0.05)),
});
const cleanShift = (s) => ({
  dx: Math.max(-4000, Math.min(4000, Number(s?.dx) || 0)),
  dy: Math.max(-4000, Math.min(4000, Number(s?.dy) || 0)),
});
const cleanSelectors = (a) => (Array.isArray(a) ? a : [])
  .map((s) => String(s).slice(0, 500)).filter(Boolean).slice(0, 60);

// GET /api/zones?page_path=/dashboard — zones for the current page.
router.get('/', async (req, res) => {
  try {
    const r = await db.query(
      `SELECT * FROM admin_layout_zones WHERE page_path = $1 ORDER BY sort, id`,
      [String(req.query.page_path || '/').slice(0, 200)]
    );
    res.json({ zones: r.rows });
  } catch (error) {
    console.error('Zones fetch failed:', error);
    res.status(500).json({ error: 'Failed to load zones' });
  }
});

// POST /api/zones — create a drawn zone.
router.post('/', async (req, res) => {
  try {
    const name = String(req.body?.name || 'Zone').trim().slice(0, 80) || 'Zone';
    const color = COLORS.includes(req.body?.color) ? req.body.color : 'cyan';
    const r = await db.query(
      `INSERT INTO admin_layout_zones (page_path, name, color, notes, rect, element_selectors, shift, apply_layout, sort, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        String(req.body?.page_path || '/').slice(0, 200), name, color,
        String(req.body?.notes || '').slice(0, 1000) || null,
        JSON.stringify(cleanRect(req.body?.rect)),
        JSON.stringify(cleanSelectors(req.body?.element_selectors)),
        JSON.stringify(cleanShift(req.body?.shift)),
        req.body?.apply_layout === true,
        Number(req.body?.sort) || 0,
        req.user.id,
      ]
    );
    res.status(201).json(r.rows[0]);
  } catch (error) {
    console.error('Zone create failed:', error);
    res.status(500).json({ error: 'Failed to create zone' });
  }
});

// PATCH /api/zones/:id — rename/recolor/note/move/resize/apply/shift/reorder.
router.patch('/:id', async (req, res) => {
  try {
    const cur = (await db.query('SELECT * FROM admin_layout_zones WHERE id = $1', [req.params.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Zone not found' });
    const b = req.body || {};
    const r = await db.query(
      `UPDATE admin_layout_zones SET
         name = $2, color = $3, notes = $4, rect = $5, element_selectors = $6,
         shift = $7, apply_layout = $8, sort = $9, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        b.name !== undefined ? String(b.name).trim().slice(0, 80) || cur.name : cur.name,
        COLORS.includes(b.color) ? b.color : cur.color,
        b.notes !== undefined ? (String(b.notes).slice(0, 1000) || null) : cur.notes,
        b.rect !== undefined ? JSON.stringify(cleanRect(b.rect)) : JSON.stringify(cur.rect),
        b.element_selectors !== undefined ? JSON.stringify(cleanSelectors(b.element_selectors)) : JSON.stringify(cur.element_selectors || []),
        b.shift !== undefined ? JSON.stringify(cleanShift(b.shift)) : JSON.stringify(cur.shift || { dx: 0, dy: 0 }),
        b.apply_layout !== undefined ? b.apply_layout === true : cur.apply_layout,
        b.sort !== undefined ? (Number(b.sort) || 0) : cur.sort,
      ]
    );
    res.json(r.rows[0]);
  } catch (error) {
    console.error('Zone update failed:', error);
    res.status(500).json({ error: 'Failed to update zone' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM admin_layout_zones WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (error) {
    console.error('Zone delete failed:', error);
    res.status(500).json({ error: 'Failed to delete zone' });
  }
});

module.exports = router;
