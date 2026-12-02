const express = require('express');
const db = require('../database/db');
const { authenticateToken, isAdmin } = require('../middleware/auth');
const tq = require('../services/trainingQueue');

const router = express.Router();
router.use(authenticateToken);

// ============================================================================
// Unified Training Data Manager — one review queue for every pipeline that
// teaches the app (deals terms, weekly ads, MDL suggestions, price data).
// Candidates never write directly into trained tables; approval always goes
// through tq.applyItem() which strictly validates before touching MDL.
// ============================================================================

const audit = async (adminId, action, detail = {}) => {
  try {
    await db.query(
      'INSERT INTO learning_admin_audit (admin_id, action, detail) VALUES ($1, $2, $3)',
      [adminId, action, JSON.stringify(detail)]
    );
  } catch { /* auditing must never break the action it records */ }
};

// ---- User-facing: suggest a term for MDL (goes to the queue, never direct) --
const suggestLimiter = new Map(); // userId -> { count, resetAt }
router.post('/suggest', async (req, res) => {
  const now = Date.now();
  const bucket = suggestLimiter.get(req.user.id) || { count: 0, resetAt: now + 3600000 };
  if (now > bucket.resetAt) { bucket.count = 0; bucket.resetAt = now + 3600000; }
  bucket.count += 1;
  suggestLimiter.set(req.user.id, bucket);
  if (bucket.count > 60) return res.status(429).json({ error: 'Too many suggestions — try later' });

  const { kind, term } = req.body || {};
  const clean = tq.sanitizeTerm(term);
  if (!tq.ALLOWED_TERM_KINDS.has(kind) || !clean) {
    return res.status(400).json({ error: 'Invalid term' });
  }
  const r = await tq.enqueue(
    [{ itemType: 'mdl_term', kind, term: clean, confidence: 0.5, context: { suggested: true } }],
    { source: 'mdl', suggestedBy: req.user.id }
  );
  res.json({ queued: r.enqueued > 0 });
});

// ---- Admin review ------------------------------------------------------------

// GET /api/training/admin/queue — paginated, filterable review queue
router.get('/admin/queue', isAdmin, async (req, res) => {
  try {
    const status = ['pending', 'approved', 'rejected', 'all'].includes(req.query.status) ? req.query.status : 'pending';
    const source = /^[a-z0-9_]{1,30}$/.test(String(req.query.source || '')) ? req.query.source : null;
    const q = String(req.query.q || '').slice(0, 80);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const params = [];
    const clauses = [];
    if (status !== 'all') { params.push(status); clauses.push(`t.status = $${params.length}`); }
    if (source) { params.push(source); clauses.push(`t.source = $${params.length}`); }
    if (q) { params.push(`%${q}%`); clauses.push(`t.payload->>'term' ILIKE $${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit, offset);
    const result = await db.query(
      `SELECT t.*, u.username AS suggested_by_name, r.username AS reviewed_by_name
       FROM training_queue t
       LEFT JOIN users u ON u.id = t.suggested_by
       LEFT JOIN users r ON r.id = t.reviewed_by
       ${where}
       ORDER BY t.priority DESC, t.created_at ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    const count = await db.query(`SELECT COUNT(*)::int AS c FROM training_queue t ${where}`, params.slice(0, -2));
    res.json({ items: result.rows, total: count.rows[0].c, limit, offset });
  } catch (error) {
    console.error('Training queue fetch failed:', error);
    res.status(500).json({ error: 'Failed to load queue' });
  }
});

// GET /api/training/admin/stats — unified pipeline health across all sources
router.get('/admin/stats', isAdmin, async (_req, res) => {
  try {
    const [queue, today, rules, pricePending] = await Promise.all([
      db.query(`SELECT source, status, COUNT(*)::int AS c, COALESCE(SUM(auto_approved::int),0)::int AS auto_c
                FROM training_queue GROUP BY source, status`),
      db.query(`SELECT source, COUNT(*)::int AS c FROM training_queue
                WHERE reviewed_at > NOW() - INTERVAL '24 hours' GROUP BY source`),
      db.query('SELECT * FROM training_rules ORDER BY source'),
      db.query(`SELECT COUNT(*)::int AS c FROM price_history_pending`).catch(() => ({ rows: [{ c: 0 }] })),
    ]);
    res.json({
      queue: queue.rows,
      reviewedToday: today.rows,
      rules: rules.rows,
      priceTrainingPending: pricePending.rows[0].c,
    });
  } catch (error) {
    console.error('Training stats failed:', error);
    res.status(500).json({ error: 'Failed to load stats' });
  }
});

// Shared review action — validates + applies (approve) or rejects.
const review = async (req, res, ids, action) => {
  if (!ids.length) return res.status(400).json({ error: 'No items' });
  const rows = (await db.query(
    `SELECT * FROM training_queue WHERE id = ANY($1::int[]) AND status = 'pending'`,
    [ids.slice(0, 200)]
  )).rows;
  let ok = 0; let failed = 0;
  for (const item of rows) {
    if (action === 'approve') {
      try {
        await tq.applyItem(item, req.user.id);
        await db.query(
          `UPDATE training_queue SET status = 'approved', reviewed_by = $1, reviewed_at = NOW() WHERE id = $2`,
          [req.user.id, item.id]
        );
        ok += 1;
      } catch { failed += 1; }
    } else {
      await db.query(
        `UPDATE training_queue SET status = 'rejected', reviewed_by = $1, reviewed_at = NOW() WHERE id = $2`,
        [req.user.id, item.id]
      );
      ok += 1;
    }
  }
  await audit(req.user.id, `training.${action}`, { count: ok, failed, source: rows[0]?.source });
  res.json({ processed: ok, failed, skipped: ids.length - rows.length });
};

router.post('/admin/queue/:id/approve', isAdmin, (req, res) =>
  review(req, res, [parseInt(req.params.id, 10) || 0], 'approve'));
router.post('/admin/queue/:id/reject', isAdmin, (req, res) =>
  review(req, res, [parseInt(req.params.id, 10) || 0], 'reject'));

// POST /api/training/admin/queue/bulk — approve/reject up to 200 at once
router.post('/admin/queue/bulk', isAdmin, (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((x) => parseInt(x, 10)).filter(Boolean) : [];
  const action = req.body?.action === 'reject' ? 'reject' : 'approve';
  return review(req, res, ids, action);
});

// GET/PUT /api/training/admin/rules — per-source offload controls
router.get('/admin/rules', isAdmin, async (_req, res) => {
  try {
    const r = await db.query('SELECT * FROM training_rules ORDER BY source');
    res.json(r.rows);
  } catch (error) {
    console.error('Training rules fetch failed:', error);
    res.status(500).json({ error: 'Failed to load rules' });
  }
});

router.put('/admin/rules/:source', isAdmin, async (req, res) => {
  try {
    const source = String(req.params.source || '');
    if (!/^[a-z0-9_]{1,30}$/.test(source)) return res.status(400).json({ error: 'Invalid source' });
    const autoApprove = req.body?.autoApprove === true;
    const minConfidence = Math.min(1, Math.max(0, Number(req.body?.minConfidence) || 0.9));
    const maxPending = Math.min(Math.max(parseInt(req.body?.maxPending, 10) || 500, 10), 10000);
    const r = await db.query(
      `INSERT INTO training_rules (source, auto_approve, min_confidence, max_pending, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (source) DO UPDATE
         SET auto_approve = $2, min_confidence = $3, max_pending = $4, updated_at = NOW()
       RETURNING *`,
      [source, autoApprove, minConfidence, maxPending]
    );
    await audit(req.user.id, 'training.rules', { source, autoApprove, minConfidence, maxPending });
    res.json(r.rows[0]);
  } catch (error) {
    console.error('Training rules update failed:', error);
    res.status(500).json({ error: 'Failed to update rules' });
  }
});

// POST /api/training/admin/harvest/deals — pull candidate MDL terms out of the
// deals/weekly-ads corpus (store names, product names, categories) into the
// queue for review. Never writes directly into trained tables.
router.post('/admin/harvest/deals', isAdmin, async (req, res) => {
  try {
    const items = [];
    const stores = await db.query(
      `SELECT name, chain, city, state FROM store_locations WHERE name IS NOT NULL LIMIT 200`
    );
    stores.rows.forEach((s) => {
      items.push({ itemType: 'mdl_term', kind: 'store', term: s.name, confidence: 0.7,
        context: { chain: s.chain, city: s.city, state: s.state } });
      if (s.chain && s.chain !== s.name) {
        items.push({ itemType: 'mdl_term', kind: 'store', term: s.chain, confidence: 0.6,
          context: { chain: true } });
      }
    });
    const dealTerms = await db.query(
      `SELECT DISTINCT item_name, category FROM store_deals
       WHERE item_name IS NOT NULL
         AND (valid_until IS NULL OR valid_until > NOW() - INTERVAL '60 days')
       LIMIT 800`
    );
    dealTerms.rows.forEach((d) => {
      items.push({ itemType: 'mdl_term', kind: 'item', term: d.item_name, confidence: 0.55,
        context: { category: d.category } });
      if (d.category) {
        items.push({ itemType: 'mdl_term', kind: 'category', term: d.category, confidence: 0.5 });
      }
    });
    const flyers = await db.query(
      `SELECT id, scraped_data FROM store_flyers
       WHERE week_end >= CURRENT_DATE - INTERVAL '8 weeks' AND scraped_data IS NOT NULL LIMIT 50`
    );
    flyers.rows.forEach((f) => {
      const data = typeof f.scraped_data === 'string' ? JSON.parse(f.scraped_data || '[]') : f.scraped_data;
      const list = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : []);
      list.slice(0, 100).forEach((it) => {
        const name = it?.name || it?.item_name || it?.title;
        if (name) {
          items.push({ itemType: 'mdl_term', kind: 'item', term: name, confidence: 0.4,
            context: { flyer: f.id, price: it.price ?? it.sale_price ?? null } });
        }
      });
    });
    const r = await tq.enqueue(items, { source: 'deals' });
    await audit(req.user.id, 'training.harvest.deals', r);
    res.json({ ...r, scanned: items.length });
  } catch (error) {
    console.error('Deals harvest failed:', error);
    res.status(500).json({ error: 'Failed to harvest deal terms' });
  }
});

module.exports = router;
