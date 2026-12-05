const db = require('../database/db');
const { canonicalizeCategory } = require('./canonicalCategory');
const { cleanName, plausibleName } = require('./flyerScraper');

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

// Junk filter is shared with the scraper (flyerScraper.plausibleName) —
// teaching stays safe even when fed hand-typed items.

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
// Category inference — when a scraper item ships no category, reuse what
// MDL already learned (mdl_category_learned -> mdl_item_names fallback).
// This is what keeps flyer imports from stacking up uncategorized rows.
const inferCategory = async (name) => {
  try {
    const normalized = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!normalized) return null;
    const r = await db.query(
      `SELECT category FROM mdl_category_learned
       WHERE normalized_name = $1 ORDER BY confidence DESC, times_seen DESC LIMIT 1`,
      [normalized]
    );
    if (r.rows[0]?.category) return canonicalizeCategory(r.rows[0].category);
    const n = await db.query(
      `SELECT predicted_category FROM mdl_item_names
       WHERE normalized_name = $1 AND predicted_category IS NOT NULL LIMIT 1`,
      [normalized]
    );
    return n.rows[0]?.predicted_category ? canonicalizeCategory(n.rows[0].predicted_category) : null;
  } catch { return null; }
};

const teachFlyerItems = async (items, storeName, flyerId = null) => {
  const stats = { products: 0, prices: 0, categories: 0, icons: 0 };
  const store = String(storeName || '').trim() || null;

  for (const it of (Array.isArray(items) ? items : [])) {
    try {
      const name = cleanName(String(it?.name || it?.item_name || it?.title || '')).slice(0, 160);
      if (!plausibleName(name)) continue;
      const p = parseFloat(it?.price ?? it?.sale_price);
      const price = Number.isFinite(p) && p > 0 && p < 9999 ? p : null;
      const icon = it?.icon || it?.image_url || it?.image || null;
      let category = it?.category ? canonicalizeCategory(it.category) : null;
      if (!category || category === 'Other') category = await inferCategory(name);
      const iconUrl = icon && /^https?:\/\//i.test(icon) ? icon : null;

      // find-or-create the product row (case-insensitive match)
      const found = await db.query(
        'SELECT id, icon_image_url FROM product_master_data WHERE lower(product_name) = lower($1)', [name]
      );
      let productId = found.rows[0]?.id;
      let createdNew = false;
      if (productId) {
        const hadIcon = !!found.rows[0].icon_image_url;
        await db.query(
          `UPDATE product_master_data SET
             category = COALESCE(category, $2),
             icon_image_url = COALESCE(icon_image_url, $4),
             common_stores = CASE
               WHEN $3::text IS NOT NULL AND NOT ($3 = ANY(COALESCE(common_stores, '{}')))
               THEN array_append(COALESCE(common_stores, '{}'), $3)
               ELSE common_stores END,
             updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [productId, category, store, iconUrl]
        );
        if (iconUrl && !hadIcon) stats.icons += 1;
      } else {
        const ins = await db.query(
          `INSERT INTO product_master_data
             (product_name, slug, category, average_price, best_store, common_stores, icon_image_url)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (product_name) DO NOTHING RETURNING id`,
          [name, slugFor(name), category, price, store, store ? [store] : null, iconUrl]
        );
        productId = ins.rows[0]?.id;
        createdNew = !!productId;
        if (!productId) {
          const again = await db.query(
            'SELECT id FROM product_master_data WHERE lower(product_name) = lower($1)', [name]
          );
          productId = again.rows[0]?.id;
        }
        stats.products += 1;
        if (iconUrl) stats.icons += 1;
      }

      // Provenance — remember which flyer taught this product/category so
      // deleting (or sanitizing) the flyer can unteach exactly its share.
      if (flyerId) {
        await db.query(
          `INSERT INTO store_flyer_taught (flyer_id, product_id, normalized_name, category, created_new)
           VALUES ($1, $2, $3, $4, $5)`,
          [flyerId, productId || null, name.toLowerCase().replace(/\s+/g, ' '), category, createdNew]
        ).catch(() => {});
      }

      if (price != null && productId) {
        await db.query(
          'INSERT INTO mdl_price_history (product_id, price, store, source, flyer_id) VALUES ($1, $2, $3, $4, $5)',
          [productId, price, store, 'flyer', flyerId]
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

/**
 * Reverse one flyer's teaching: remove its price rows, give its category
 * contributions back (times_seen decrement, drop at zero), and delete
 * products it created that nothing else now supports. Runs when a flyer
 * is deleted — pre-147 flyers have no provenance so this is a no-op for
 * them (see pruneFlyerJunk for the legacy path).
 */
const unteachFlyer = async (flyerId) => {
  const stats = { prices: 0, categories: 0, products: 0 };
  try {
    const taught = await db.query(
      'SELECT product_id, normalized_name, category, created_new FROM store_flyer_taught WHERE flyer_id = $1',
      [flyerId]
    );
    if (!taught.rows.length) return stats;

    const priceDel = await db.query('DELETE FROM mdl_price_history WHERE flyer_id = $1', [flyerId]);
    stats.prices = priceDel.rowCount || 0;

    for (const t of taught.rows) {
      if (t.category) {
        try {
          await db.query(
            `UPDATE mdl_category_learned SET times_seen = times_seen - 1,
               confidence = GREATEST(0.3, confidence - 0.02)
             WHERE normalized_name = $1 AND category = $2 AND source = 'flyer'`,
            [t.normalized_name, t.category]
          );
          const z = await db.query(
            `DELETE FROM mdl_category_learned WHERE normalized_name = $1 AND category = $2
               AND source = 'flyer' AND times_seen <= 0`,
            [t.normalized_name, t.category]
          );
          stats.categories += z.rowCount || 0;
        } catch { /* per-row guard */ }
      }
    }

    // Products this flyer created that now have no price evidence left —
    // the flyer's catalog rows, gone with the flyer.
    const orphanIds = taught.rows
      .filter((t) => t.created_new && t.product_id)
      .map((t) => t.product_id);
    if (orphanIds.length) {
      const del = await db.query(
        `DELETE FROM product_master_data p WHERE p.id = ANY($1::int[])
           AND NOT EXISTS (SELECT 1 FROM mdl_price_history ph WHERE ph.product_id = p.id)`,
        [orphanIds]
      );
      stats.products = del.rowCount || 0;
    }

    // Recalculate averages for surviving products this flyer priced.
    const touched = [...new Set(taught.rows.map((t) => t.product_id).filter(Boolean))];
    if (touched.length) {
      await db.query(
        `UPDATE product_master_data p SET
           average_price = (SELECT AVG(price) FROM mdl_price_history WHERE product_id = p.id),
           last_price_update = CURRENT_TIMESTAMP
         WHERE p.id = ANY($1::int[])`,
        [touched]
      );
    }

    await db.query('DELETE FROM store_flyer_taught WHERE flyer_id = $1', [flyerId]);
  } catch (e) {
    console.warn('unteachFlyer failed (non-fatal):', e.message);
  }
  return stats;
};

/**
 * Legacy cleanup for flyer junk taught BEFORE provenance existed:
 * purge product/category/name rows whose names fail the shared junk
 * filter, but only when their only price evidence is flyer-sourced
 * (manually curated products are never touched).
 */
const pruneFlyerJunk = async () => {
  const stats = { products: 0, categories: 0, names: 0 };
  try {
    const prods = await db.query(
      `SELECT p.id, p.product_name FROM product_master_data p
       WHERE EXISTS (SELECT 1 FROM mdl_price_history ph
                     WHERE ph.product_id = p.id AND ph.source = 'flyer')
         AND NOT EXISTS (SELECT 1 FROM mdl_price_history ph2
                         WHERE ph2.product_id = p.id AND ph2.source <> 'flyer')`
    );
    const junkIds = prods.rows.filter((r) => !plausibleName(cleanName(r.product_name))).map((r) => r.id);
    if (junkIds.length) {
      const del = await db.query('DELETE FROM product_master_data WHERE id = ANY($1::int[])', [junkIds]);
      stats.products = del.rowCount || 0; // price history + variants cascade
    }

    const cats = await db.query(`SELECT normalized_name, category FROM mdl_category_learned WHERE source = 'flyer'`);
    for (const r of cats.rows) {
      if (plausibleName(cleanName(r.normalized_name))) continue;
      try {
        const d = await db.query(
          'DELETE FROM mdl_category_learned WHERE normalized_name = $1 AND category = $2',
          [r.normalized_name, r.category]
        );
        stats.categories += d.rowCount || 0;
      } catch { /* per-row guard */ }
    }

    const names = await db.query(
      `SELECT normalized_name FROM mdl_item_names WHERE is_trained = true`
    );
    const junkNames = names.rows.filter((r) => !plausibleName(cleanName(r.normalized_name))).map((r) => r.normalized_name);
    if (junkNames.length) {
      const d = await db.query('DELETE FROM mdl_item_names WHERE normalized_name = ANY($1::text[])', [junkNames]);
      stats.names = d.rowCount || 0;
    }
  } catch (e) {
    console.warn('pruneFlyerJunk failed (non-fatal):', e.message);
  }
  return stats;
};

module.exports = { learnCategory, teachFlyerItems, unteachFlyer, pruneFlyerJunk };
