const db = require('../database/db');
const tq = require('./trainingQueue');

// ============================================================================
// Training harvesters — each source scans its corpus for candidate training
// data and enqueues it (deduped, bounded, validated by the queue). Never
// writes into trained tables directly. Called by the admin harvest buttons
// and by the scheduled harvest job in learningRollup.
// ============================================================================

// deals + weekly_ad — store names/chains, deal item names/categories, and
// weekly-ad flyer items become MDL vocabulary candidates.
const harvestDeals = async () => {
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
  return { ...r, scanned: items.length };
};

// learning — vocabulary mined from real usage: repeated search terms and
// staging/item names that users actually type become MDL candidates with
// confidence scaled by frequency.
const harvestLearning = async () => {
  const items = [];
  const searches = await db.query(
    `SELECT data->>'q' AS term, COUNT(*)::int AS uses
     FROM user_learning_events
     WHERE kind = 'search.query' AND data ? 'q'
       AND created_at >= NOW() - INTERVAL '60 days'
     GROUP BY 1 HAVING COUNT(*) >= 2
     ORDER BY uses DESC LIMIT 400`
  );
  searches.rows.forEach((r) => {
    items.push({
      itemType: 'mdl_term', kind: 'item', term: r.term,
      confidence: Math.min(0.9, 0.3 + r.uses * 0.05),
      context: { searches: r.uses },
    });
  });
  const dealViews = await db.query(
    `SELECT data->>'store' AS term, COUNT(*)::int AS uses
     FROM user_learning_events
     WHERE kind = 'deal.view' AND data ? 'store'
       AND created_at >= NOW() - INTERVAL '60 days'
     GROUP BY 1 HAVING COUNT(*) >= 2
     ORDER BY uses DESC LIMIT 200`
  );
  dealViews.rows.forEach((r) => {
    items.push({
      itemType: 'mdl_term', kind: 'store', term: r.term,
      confidence: Math.min(0.85, 0.3 + r.uses * 0.05),
      context: { views: r.uses },
    });
  });
  const r = await tq.enqueue(items, { source: 'learning' });
  return { ...r, scanned: items.length };
};

const HARVESTERS = { deals: harvestDeals, weekly_ad: harvestDeals, learning: harvestLearning };

module.exports = { harvestDeals, harvestLearning, HARVESTERS };
