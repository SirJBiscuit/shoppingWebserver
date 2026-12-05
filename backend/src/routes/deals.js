const express = require('express');
const db = require('../database/db');
const { authenticateToken } = require('../middleware/auth');
const { requireFeature } = require('../middleware/featureAccess');
const { sanitizeItems } = require('../utils/flyerScraper');

const router = express.Router();

router.use(authenticateToken);
// Feature flag gate — see services/featureFlags.js (state lifecycle + overrides)
router.use(requireFeature('store_deals'));

// Get weekly deals for a store
router.get('/stores/:storeId/deals', async (req, res) => {
  const { storeId } = req.params;

  try {
    const result = await db.query(
      `SELECT * FROM store_deals 
       WHERE store_id = $1 
       AND valid_until > NOW()
       ORDER BY savings DESC, valid_until ASC`,
      [storeId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching deals:', error);
    res.status(500).json({ error: 'Failed to fetch deals' });
  }
});

// Get digital coupons for a store
router.get('/stores/:storeId/coupons', async (req, res) => {
  const { storeId } = req.params;

  try {
    const result = await db.query(
      `SELECT dc.*, 
       EXISTS(SELECT 1 FROM user_coupons WHERE user_id = $1 AND coupon_id = dc.id) as clipped
       FROM digital_coupons dc
       WHERE dc.store_id = $2 
       AND dc.valid_until > NOW()
       ORDER BY dc.discount_amount DESC`,
      [req.user.userId, storeId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching coupons:', error);
    res.status(500).json({ error: 'Failed to fetch coupons' });
  }
});

// Clip a coupon to user's wallet
router.post('/coupons/:couponId/clip', async (req, res) => {
  const { couponId } = req.params;

  try {
    await db.query(
      `INSERT INTO user_coupons (user_id, coupon_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, coupon_id) DO NOTHING`,
      [req.user.userId, couponId]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Error clipping coupon:', error);
    res.status(500).json({ error: 'Failed to clip coupon' });
  }
});

// Get user's clipped coupons
router.get('/coupons/my-wallet', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT dc.*, uc.clipped_at, uc.used_at, sl.name as store_name
       FROM user_coupons uc
       JOIN digital_coupons dc ON uc.coupon_id = dc.id
       JOIN store_locations sl ON dc.store_id = sl.id
       WHERE uc.user_id = $1 
       AND dc.valid_until > NOW()
       AND uc.used_at IS NULL
       ORDER BY dc.valid_until ASC`,
      [req.user.userId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching wallet:', error);
    res.status(500).json({ error: 'Failed to fetch coupons' });
  }
});

// Find nearest stores with deals
router.get('/stores/nearby', async (req, res) => {
  const { latitude, longitude, radius = 25 } = req.query;

  if (!latitude || !longitude) {
    return res.status(400).json({ error: 'Latitude and longitude required' });
  }

  try {
    // Using Haversine formula to calculate distance
    const result = await db.query(
      `SELECT sl.*, 
       COUNT(DISTINCT sd.id) as deal_count,
       COUNT(DISTINCT dc.id) as coupon_count,
       (3959 * acos(
         cos(radians($1)) * cos(radians(latitude)) * 
         cos(radians(longitude) - radians($2)) + 
         sin(radians($1)) * sin(radians(latitude))
       )) AS distance
       FROM store_locations sl
       LEFT JOIN store_deals sd ON sl.id = sd.store_id AND sd.valid_until > NOW()
       LEFT JOIN digital_coupons dc ON sl.id = dc.store_id AND dc.valid_until > NOW()
       WHERE sl.latitude IS NOT NULL 
       AND sl.longitude IS NOT NULL
       GROUP BY sl.id
       HAVING (3959 * acos(
         cos(radians($1)) * cos(radians(latitude)) * 
         cos(radians(longitude) - radians($2)) + 
         sin(radians($1)) * sin(radians(latitude))
       )) < $3
       ORDER BY distance ASC
       LIMIT 20`,
      [parseFloat(latitude), parseFloat(longitude), parseFloat(radius)]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error finding nearby stores:', error);
    res.status(500).json({ error: 'Failed to find stores' });
  }
});

// Match shopping list items with deals
router.get('/lists/:listId/deal-matches', async (req, res) => {
  const { listId } = req.params;

  try {
    // Get list items
    const itemsResult = await db.query(
      'SELECT * FROM shopping_list_items WHERE shopping_list_id = $1',
      [listId]
    );

    // Get store for this list
    const listResult = await db.query(
      'SELECT store_id FROM shopping_lists WHERE id = $1',
      [listId]
    );

    if (!listResult.rows[0]?.store_id) {
      return res.json({ items: itemsResult.rows, matches: [] });
    }

    const storeId = listResult.rows[0].store_id;

    // Find matching deals
    const dealsResult = await db.query(
      `SELECT sd.*, sli.id as item_id, sli.item_name as list_item_name
       FROM store_deals sd
       JOIN shopping_list_items sli ON (
         LOWER(sd.item_name) LIKE '%' || LOWER(sli.item_name) || '%' OR
         LOWER(sli.item_name) LIKE '%' || LOWER(sd.item_name) || '%' OR
         sd.category = sli.category
       )
       WHERE sd.store_id = $1 
       AND sli.shopping_list_id = $2
       AND sd.valid_until > NOW()
       ORDER BY sd.savings DESC`,
      [storeId, listId]
    );

    res.json({
      items: itemsResult.rows,
      matches: dealsResult.rows,
      totalSavings: dealsResult.rows.reduce((sum, deal) => sum + parseFloat(deal.savings || 0), 0)
    });
  } catch (error) {
    console.error('Error matching deals:', error);
    res.status(500).json({ error: 'Failed to match deals' });
  }
});

// ============================================================================
// Weekly ads + learning-personalized ranking
// Region/state prefs pick which stores' weekly ads apply; deal.view learning
// events teach which stores/categories each user actually looks at.
// ============================================================================

// US state abbrev <-> name so a user's "OH" pref matches stores saved as
// "Ohio", "oh", or "OH" — exact-match filtering silently emptied the
// weekly-ads + for-you pools whenever the two sides disagreed on format.
const STATE_NAMES = {
  AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california',
  CO: 'colorado', CT: 'connecticut', DE: 'delaware', FL: 'florida', GA: 'georgia',
  HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa',
  KS: 'kansas', KY: 'kentucky', LA: 'louisiana', ME: 'maine', MD: 'maryland',
  MA: 'massachusetts', MI: 'michigan', MN: 'minnesota', MS: 'mississippi', MO: 'missouri',
  MT: 'montana', NE: 'nebraska', NV: 'nevada', NH: 'new hampshire', NJ: 'new jersey',
  NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota', OH: 'ohio',
  OK: 'oklahoma', OR: 'oregon', PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina',
  SD: 'south dakota', TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont',
  VA: 'virginia', WA: 'washington', WV: 'west virginia', WI: 'wisconsin', WY: 'wyoming',
  DC: 'district of columbia',
};
const stateVariants = (input) => {
  const v = String(input || '').trim().toLowerCase();
  if (!v) return null;
  const out = new Set([v]);
  const up = v.toUpperCase();
  if (STATE_NAMES[up]) { out.add(up.toLowerCase()); out.add(STATE_NAMES[up]); }
  const abbr = Object.entries(STATE_NAMES).find(([, n]) => n === v)?.[0];
  if (abbr) out.add(abbr.toLowerCase());
  return [...out];
};

const dealPrefs = async (userId) => {
  try {
    const r = await db.query('SELECT region, state, city, store_ids FROM user_deals_prefs WHERE user_id = $1', [userId]);
    return r.rows[0] || {};
  } catch { return {}; }
};

// Categories/stores a user views most in deal screens — from learning events.
const dealViewBoosts = async (userId) => {
  try {
    const r = await db.query(
      `SELECT data->>'category' AS category, data->>'storeId' AS store_id, COUNT(*)::int AS n
       FROM user_learning_events WHERE user_id = $1 AND kind = 'deal.view'
       GROUP BY 1, 2`,
      [userId]
    );
    const cats = {}; const stores = {};
    r.rows.forEach((row) => {
      if (row.category) cats[row.category] = (cats[row.category] || 0) + row.n;
      if (row.store_id) stores[row.store_id] = (stores[row.store_id] || 0) + row.n;
    });
    return { cats, stores };
  } catch { return { cats: {}, stores: {} }; }
};

// GET/PUT /api/deals/preferences — region/state/city + followed stores
router.get('/preferences', async (req, res) => {
  res.json(await dealPrefs(req.user.userId || req.user.id));
});

router.put('/preferences', async (req, res) => {
  try {
    const region = String(req.body?.region || '').slice(0, 20) || null;
    const state = String(req.body?.state || '').slice(0, 50) || null;
    const city = String(req.body?.city || '').slice(0, 100) || null;
    const storeIds = (Array.isArray(req.body?.storeIds) ? req.body.storeIds : [])
      .map((n) => parseInt(n, 10)).filter(Number.isInteger).slice(0, 50);
    await db.query(
      `INSERT INTO user_deals_prefs (user_id, region, state, city, store_ids, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (user_id) DO UPDATE SET region = $2, state = $3, city = $4, store_ids = $5, updated_at = NOW()`,
      [req.user.userId || req.user.id, region, state, city, storeIds]
    );
    res.json({ region, state, city, storeIds });
  } catch {
    res.status(500).json({ error: 'Failed to save deal preferences' });
  }
});

// GET /api/deals/weekly-ads — this week's ad flyers for the user's region.
// item_count + data_quality let the widget gate thin/malformed ads without
// trusting scraped_data blindly; scraped_data itself ships so the widget
// can render the real ad (name/price rows) for the user's store.
router.get('/weekly-ads', async (req, res) => {
  try {
    const prefs = await dealPrefs(req.user.userId || req.user.id);
    // Widget settings send state/city as query params — honor them over
    // saved prefs so the settings gear takes effect instantly, and treat
    // the prefs row as the fallback default for callers that send none.
    const state = (req.query.state !== undefined ? req.query.state : prefs.state) || null;
    const city = (req.query.city !== undefined ? req.query.city : prefs.city) || null;
    const states = state ? stateVariants(state) : null;
    const result = await db.query(
      `SELECT f.*, sl.name AS store_name, sl.city, sl.state, sl.chain,
              (SELECT COUNT(*) FROM store_deals sd
               WHERE sd.store_id = sl.id AND sd.valid_until > NOW())::int AS live_deals,
              CASE WHEN f.scraped_data IS NULL THEN 0
                   WHEN jsonb_typeof(f.scraped_data) = 'array' THEN jsonb_array_length(f.scraped_data)
                   WHEN f.scraped_data ? 'items' AND jsonb_typeof(f.scraped_data->'items') = 'array'
                     THEN jsonb_array_length(f.scraped_data->'items')
                   ELSE 0 END AS item_count,
              CASE WHEN f.scraped_data IS NULL THEN 'empty'
                   WHEN jsonb_typeof(f.scraped_data) NOT IN ('array','object') THEN 'malformed'
                   WHEN jsonb_typeof(f.scraped_data) = 'array' AND jsonb_array_length(f.scraped_data) = 0 THEN 'empty'
                   WHEN jsonb_typeof(f.scraped_data) = 'object' AND NOT (f.scraped_data ? 'items') THEN 'malformed'
                   ELSE 'ok' END AS data_quality
       FROM store_flyers f JOIN store_locations sl ON sl.id = f.store_id
       WHERE f.week_start <= CURRENT_DATE AND f.week_end >= CURRENT_DATE
         AND ($1::text[] IS NULL OR lower(sl.state) = ANY($1))
         AND ($2::text IS NULL OR lower(sl.city) = lower($2))
       ORDER BY sl.state, sl.name`,
      [states, city]
    );
    // Sanitize scraped_data on the way out — flyers saved before the
    // hardened item gate still carry glued-price/boilerplate rows; the
    // widget should never render "Current price: $1.59$159".
    const flyers = result.rows.map((f) => {
      if (!f.scraped_data) return f;
      const wrapped = !Array.isArray(f.scraped_data);
      const raw = wrapped ? (f.scraped_data?.items || []) : f.scraped_data;
      const clean = sanitizeItems(raw);
      return { ...f, scraped_data: wrapped ? { ...f.scraped_data, items: clean } : clean };
    });
    res.json({ flyers, prefs });
  } catch {
    res.status(500).json({ error: 'Failed to load weekly ads' });
  }
});

// GET /api/deals/for-you — personalized deals: region stores + followed
// stores first, then boosted by learned view history, then savings.
router.get('/for-you', async (req, res) => {
  try {
    const userId = req.user.userId || req.user.id;
    const [prefs, boosts, unlockRow] = await Promise.all([
      dealPrefs(userId),
      dealViewBoosts(userId),
      db.query('SELECT unlocks FROM learning_settings WHERE id = TRUE'),
    ]);
    const followed = new Set((prefs.store_ids || []).map(Number));
    // Learned ranking is an unlocked capability — admin enables it in
    // AdminMDL once enough deal.view data exists. Disabled = pure savings order.
    const learnedOn = unlockRow.rows[0]?.unlocks?.['weekly-deals']?.enabled === true;
    const effBoosts = learnedOn ? boosts : { cats: {}, stores: {} };
    const state = (req.query.state !== undefined ? req.query.state : prefs.state) || null;
    const city = (req.query.city !== undefined ? req.query.city : prefs.city) || null;
    const states = state ? stateVariants(state) : null;
    const result = await db.query(
      `SELECT sd.*, sl.name AS store_name, sl.city, sl.state, sl.chain
       FROM store_deals sd JOIN store_locations sl ON sl.id = sd.store_id
       WHERE sd.valid_until > NOW()
         AND ($1::text[] IS NULL OR lower(sl.state) = ANY($1))
         AND ($2::text IS NULL OR lower(sl.city) = lower($2))
       ORDER BY sd.savings DESC NULLS LAST LIMIT 300`,
      [states, city]
    );
    const deals = result.rows.map((d) => ({
      ...d,
      score: (followed.has(d.store_id) ? 100 : 0)
        + (effBoosts.stores[d.store_id] || 0) * 10
        + (effBoosts.cats[d.category] || 0) * 5
        + parseFloat(d.savings || 0),
      learned: (effBoosts.stores[d.store_id] || 0) + (effBoosts.cats[d.category] || 0) > 0,
    })).sort((a, b) => b.score - a.score).slice(0, 150);
    res.json({ deals, prefs, learnedBoost: learnedOn && (Object.keys(boosts.cats).length + Object.keys(boosts.stores).length > 0) });
  } catch {
    res.status(500).json({ error: 'Failed to load personalized deals' });
  }
});

module.exports = router;
