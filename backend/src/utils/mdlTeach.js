const db = require('../database/db');
const { canonicalizeCategory } = require('./canonicalCategory');

/**
 * mdlTeach — turns trusted, admin-reviewed item data into MDL knowledge:
 * product rows in product_master_data, priced sightings in
 * mdl_price_history (rolling average_price + confidence), and
 * name -> category mappings via mdl_category_learned / mdl_item_names.
 *
 * Callers: flyer approval (store_flyers), direct flyer entry — anywhere
 * a human has already vetted the items. Never throws per-item: a bad row
 * must not abort the batch or the caller's write path.
 */

/**
 * Learn a name -> canonical category mapping (064 mdl_category_learned).
 * Confidence grows with repetition; keeps mdl_item_names predictions fresh.
 * Never throws — learning must not break the caller's write path.
 */
const learnCategory = async (itemName, category, source = 'usage', baseConfidence = 0.60) => {
  try {
    const normalized = String(itemName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const canonical = canonicalizeCategory(category);
    if (!normalized || canonical === 'Other') return;
    await db.query(
      `INSERT INTO mdl_category_learned (normalized_name, category, times_seen, confidence, source)
       VALUES ($1, $2, 1, $3, $4)
       ON CONFLICT (normalized_name, category) DO UPDATE SET
         times_seen = mdl_category_learned.times_seen + 1,
         confidence = LEAST(0.95, mdl_category_learned.confidence + 0.02),
         updated_at = CURRENT_TIMESTAMP`,
      [normalized, canonical, baseConfidence, source]
    );
    await db.query(
      `UPDATE mdl_item_names n
       SET predicted_category = $2, category_confidence = $3, is_trained = true
       WHERE n.normalized_name = $1
         AND (n.category_confidence IS NULL OR n.category_confidence <= $3)`,
      [normalized, canonical, baseConfidence]
    );
  } catch (e) {
    console.warn('learnCategory failed (non-fatal):', e.message);
  }
};

// Same shape of junk filter the scraper uses — keep it independent so
// teaching stays safe even when fed hand-typed items.
const plausibleName = (s) => {
  if (!s || s.length < 3 || s.length > 200) return false;
  if (!/[a-zA-Z]/.test(s)) return false;
  if (/^(save|sale|was|now|with|card|limit|price|ad|weekly|valid|offer|deal)\b/i.test(s)) return false;
  if ((s.match(/\d/g) || []).length > s.length / 2) return false;
  return true;
};

const slugFor = (name) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'product';
  return `${base}-${Math.random().toString(36).slice(2, 7)}`;
};

/**
 * Teach MDL from a reviewed item list.
 * @param {Array<{name, price?, category?}>} items - admin-approved items
 * @param {string} storeName - where the flyer/deal was seen
 * @returns {Promise<{products:number, prices:number, categories:number}>}
 */
const teachFlyerItems = async (items, storeName) => {
  const stats = { products: 0, prices: 0, categories: 0 };
  const store = String(storeName || '').trim() || null;

  for (const it of (Array.isArray(items) ? items : [])) {
    try {
      const name = String(it?.name || it?.item_name || it?.title || '').trim().slice(0, 200);
      if (!plausibleName(name)) continue;
      const p = parseFloat(it?.price ?? it?.sale_price);
      const price = Number.isFinite(p) && p > 0 && p < 9999 ? p : null;
      const category = it?.category ? canonicalizeCategory(it.category) : null;

      // find-or-create the product row (case-insensitive match)
      const found = await db.query(
        'SELECT id FROM product_master_data WHERE lower(product_name) = lower($1)', [name]
      );
      let productId = found.rows[0]?.id;
      if (productId) {
        await db.query(
          `UPDATE product_master_data SET
             category = COALESCE(category, $2),
             common_stores = CASE
               WHEN $3::text IS NOT NULL AND NOT ($3 = ANY(COALESCE(common_stores, '{}')))
               THEN array_append(COALESCE(common_stores, '{}'), $3)
               ELSE common_stores END,
             updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [productId, category, store]
        );
      } else {
        const ins = await db.query(
          `INSERT INTO product_master_data
             (product_name, slug, category, average_price, best_store, common_stores)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (product_name) DO NOTHING RETURNING id`,
          [name, slugFor(name), category, price, store, store ? [store] : null]
        );
        productId = ins.rows[0]?.id;
        if (!productId) {
          const again = await db.query(
            'SELECT id FROM product_master_data WHERE lower(product_name) = lower($1)', [name]
          );
          productId = again.rows[0]?.id;
        }
        stats.products += 1;
      }

      if (price != null && productId) {
        await db.query(
          'INSERT INTO mdl_price_history (product_id, price, store, source) VALUES ($1, $2, $3, $4)',
          [productId, price, store, 'flyer']
        );
        await db.query(
          `UPDATE product_master_data SET
             average_price = (SELECT AVG(price) FROM mdl_price_history WHERE product_id = $1),
             price_confidence = LEAST(100, COALESCE(price_confidence, 0) + 5),
             last_price_update = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [productId]
        );
        stats.prices += 1;
      }

      if (category && category !== 'Other') {
        await learnCategory(name, category, 'flyer', 0.75);
        stats.categories += 1;
      }
    } catch (e) {
      console.warn('teachFlyerItems: item failed (non-fatal):', e.message);
    }
  }
  return stats;
};

module.exports = { learnCategory, teachFlyerItems };
