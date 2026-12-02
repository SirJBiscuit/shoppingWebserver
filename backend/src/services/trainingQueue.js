const db = require('../database/db');

// ============================================================================
// Training Queue — uncorruptable training-data pipeline.
// Every source (deals, weekly ads, MDL suggestions, price data, future feeds)
// enqueues candidates here. Nothing writes directly into trained tables:
// approval — manual or rules-based auto — always flows through applyItem(),
// which validates the payload strictly before touching a trained table.
// ============================================================================

const ALLOWED_TERM_KINDS = new Set(['unit', 'item', 'store', 'category', 'brand', 'other']);
const MAX_TERM_LEN = 120;
const MAX_ENQUEUE_BATCH = 500;

// Strip anything that could corrupt downstream consumers: control chars,
// markup, excessive whitespace, oversize terms.
const sanitizeTerm = (raw) => {
  const term = [...String(raw || '')
    .replace(/[<>"'`\\{}[\]|]/g, ' ')
    .replace(/\s+/g, ' ')]
    .filter((c) => { const n = c.codePointAt(0); return n > 31 && n !== 127; })
    .join('')
    .trim()
    .slice(0, MAX_TERM_LEN);
  return term.length >= 2 ? term : null;
};

const normalize = (term) => term.toLowerCase();

const loadRules = async (source) => {
  const r = await db.query('SELECT * FROM training_rules WHERE source = $1', [source]);
  return r.rows[0] || { auto_approve: false, min_confidence: 0.9, max_pending: 500 };
};

// Apply a queued item to its trained table — the ONLY write path.
// Returns true when applied. Throws on invalid payload (never partial writes).
const applyItem = async (item, reviewerId) => {
  if (item.item_type === 'mdl_term') {
    const kind = String(item.payload?.kind || '');
    const term = sanitizeTerm(item.payload?.term);
    if (!ALLOWED_TERM_KINDS.has(kind) || !term) {
      throw new Error('Invalid term payload');
    }
    await db.query(
      `INSERT INTO mdl_custom_terms (kind, term, status, created_by, usage_count, approved_by, approved_at)
       VALUES ($1, $2, 'approved', $3, $4, $5, NOW())
       ON CONFLICT (kind, term) DO UPDATE
         SET status = 'approved', approved_by = $5, approved_at = NOW(),
             usage_count = mdl_custom_terms.usage_count + 1`,
      [kind, term, item.suggested_by || null, Math.max(1, Math.round(item.confidence * 10)), reviewerId || null]
    );
    return true;
  }
  throw new Error(`Unknown item_type: ${item.item_type}`);
};

// Enqueue validated candidates. Deduped per (source, dedupe_key); honors the
// source's max_pending bound so a runaway pipeline can't flood the queue.
// Auto-approves through applyItem() only when rules allow AND confidence meets
// the threshold — same validation path as manual approval.
const enqueue = async (items, { source, suggestedBy = null } = {}) => {
  if (!Array.isArray(items) || !items.length) return { enqueued: 0 };
  const rules = await loadRules(source);
  const pending = await db.query(
    "SELECT COUNT(*)::int AS c FROM training_queue WHERE source = $1 AND status = 'pending'",
    [source]
  );
  let room = Math.max(0, (rules.max_pending || 500) - pending.rows[0].c);
  let enqueued = 0;
  let autoApproved = 0;

  for (const raw of items.slice(0, MAX_ENQUEUE_BATCH)) {
    if (room <= 0) break;
    const itemType = String(raw?.itemType || 'mdl_term');
    const kind = String(raw?.kind || '');
    const term = sanitizeTerm(raw?.term);
    if (itemType !== 'mdl_term' || !ALLOWED_TERM_KINDS.has(kind) || !term) continue;
    const confidence = Math.min(1, Math.max(0, Number(raw?.confidence) || 0.5));
    const dedupeKey = `${itemType}:${kind}:${normalize(term)}`;
    const priority = Math.min(100, Math.max(-100, Math.round(Number(raw?.priority) || 0)));

    const ins = await db.query(
      `INSERT INTO training_queue (source, item_type, payload, dedupe_key, confidence, priority, suggested_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (source, dedupe_key) DO NOTHING
       RETURNING *`,
      [source, itemType, JSON.stringify({ kind, term, context: raw?.context || {} }),
       dedupeKey, confidence, priority, suggestedBy]
    );
    if (!ins.rows.length) continue;
    enqueued += 1;
    room -= 1;

    if (rules.auto_approve && confidence >= Number(rules.min_confidence || 0.9)) {
      try {
        await applyItem(ins.rows[0], null);
        await db.query(
          `UPDATE training_queue SET status = 'approved', auto_approved = TRUE, reviewed_at = NOW() WHERE id = $1`,
          [ins.rows[0].id]
        );
        autoApproved += 1;
      } catch { /* stays pending for human review on validation failure */ }
    }
  }
  return { enqueued, autoApproved };
};

module.exports = { enqueue, applyItem, sanitizeTerm, loadRules, ALLOWED_TERM_KINDS };
