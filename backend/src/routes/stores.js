const express = require('express');
const db = require('../database/db');
const { authenticateToken, isAdmin } = require('../middleware/auth');
const { requireFeature } = require('../middleware/featureAccess');
const { normName, learnTerm, resolveStore } = require('../services/mdlTerms');
const { scrapeFlyerUrl, discoverFlyerUrl, sanitizeItems } = require('../utils/flyerScraper');
const { teachFlyerItems, unteachFlyer, pruneFlyerJunk } = require('../utils/mdlTeach');

const router = express.Router();

router.use(authenticateToken);
// Feature flag gate — see services/featureFlags.js (state lifecycle + overrides)
router.use(requireFeature('store_locations'));

// Get user's custom stores
// Admin: every store in the system, across all users, with owner names.
router.get('/admin/all', isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT s.*, u.username AS owner_name,
              (SELECT COUNT(*) FROM user_favorite_stores f WHERE f.store_location_id = s.id)::int AS favorited_by
       FROM store_locations s
       LEFT JOIN users u ON u.id = s.created_by
       ORDER BY s.created_at DESC NULLS LAST`
    );
    res.json({ stores: result.rows });
  } catch (error) {
    console.error('Error fetching all stores (admin):', error);
    res.status(500).json({ error: 'Failed to fetch stores' });
  }
});

// Admin: remove any store (not just own).
router.delete('/admin/:storeId', isAdmin, async (req, res) => {
  try {
    const { storeId } = req.params;
    const result = await db.query('DELETE FROM store_locations WHERE id = $1 RETURNING id, name', [storeId]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Store not found' });
    res.json({ message: `Store "${result.rows[0].name}" removed`, store: result.rows[0] });
  } catch (error) {
    console.error('Error deleting store (admin):', error);
    res.status(500).json({ error: 'Failed to delete store' });
  }
});

// Admin: every weekly-ad flyer across all stores, newest week first —
// plus a stats summary (total flyers / items / stores covered) so the
// Flyers tab can answer "how much ad data do we have".
// Registered before /:storeId/flyers so "admin" isn't parsed as a store id.
router.get('/admin/flyers', isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT f.*, sl.name AS store_name, sl.chain, sl.city, sl.state,
              CASE WHEN f.scraped_data IS NULL THEN 0
                   WHEN jsonb_typeof(f.scraped_data) = 'array' THEN jsonb_array_length(f.scraped_data)
                   WHEN f.scraped_data ? 'items' THEN jsonb_array_length(f.scraped_data->'items')
                   ELSE 0 END AS item_count
       FROM store_flyers f JOIN store_locations sl ON sl.id = f.store_id
       ORDER BY f.week_start DESC NULLS LAST, f.created_at DESC`
    );
    const stats = {
      flyers: result.rows.length,
      items: result.rows.reduce((s, f) => s + (f.item_count || 0), 0),
      stores: new Set(result.rows.map((f) => f.store_id)).size,
    };
    res.json({ flyers: result.rows, stats });
  } catch (error) {
    console.error('Error fetching flyers (admin):', error);
    res.status(500).json({ error: 'Failed to fetch flyers' });
  }
});

// Admin: scrape a weekly-ad page and return sale-item candidates for
// review — nothing is saved here; the admin confirms into the items box.
router.post('/admin/flyers/scrape', isAdmin, async (req, res) => {
  try {
    const { url } = req.body;
    if (!url || !/^https?:\/\//i.test(url)) {
      return res.status(400).json({ error: 'A valid flyer page URL is required' });
    }
    const result = await scrapeFlyerUrl(url);
    res.json(result);
  } catch (error) {
    console.error('Error scraping flyer:', error.message);
    res.status(502).json({ error: `Scrape failed: ${error.message}` });
  }
});

// Admin: auto-discover weekly ads. Probes each store's known-chain ad
// page / homepage ad links / common ad paths; whatever yields items is
// queued in store_flyer_candidates for review (nothing auto-publishes).
// Pass { storeId } to probe a single store; otherwise sweeps all stores.
router.post('/admin/flyers/discover', isAdmin, async (req, res) => {
  try {
    const { storeId } = req.body || {};
    const stores = await db.query(
      `SELECT id, name, store_name, chain, store_chain, zip_code, city, state FROM store_locations
       WHERE ($1::int IS NULL OR id = $1)
         AND NOT EXISTS (SELECT 1 FROM store_flyer_candidates c
                         WHERE c.store_id = store_locations.id AND c.status = 'pending')
         AND NOT EXISTS (SELECT 1 FROM store_flyers f
                         WHERE f.store_id = store_locations.id
                           AND f.week_end >= CURRENT_DATE)
       ORDER BY id LIMIT 50`,
      [storeId || null]
    );

    const results = [];
    for (const s of stores.rows) {
      try {
        const found = await discoverFlyerUrl(s);
        if (found) {
          // Sanitize at the door — the packet the admin reviews is already
          // deduped and free of glued-price/boilerplate junk.
          const items = cleanFlyerItems(found.items);
          const ins = await db.query(
            `INSERT INTO store_flyer_candidates
               (store_id, flyer_url, items, item_count, source, discovered_url)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [s.id, found.url, JSON.stringify(items), items.length, found.source, found.url]
          );
          results.push({ store_id: s.id, store: s.name || s.store_name, status: 'found', items: items.length, url: found.url, candidate_id: ins.rows[0].id });
        } else {
          results.push({ store_id: s.id, store: s.name || s.store_name, status: 'not_found' });
        }
      } catch (e) {
        results.push({ store_id: s.id, store: s.name || s.store_name, status: 'error', error: e.message });
      }
    }
    res.json({ checked: stores.rows.length, found: results.filter((r) => r.status === 'found').length, results });
  } catch (error) {
    console.error('Error discovering flyers:', error);
    res.status(500).json({ error: 'Discovery failed' });
  }
});

// Admin: the review queue — discovered flyers awaiting approval.
router.get('/admin/flyers/candidates', isAdmin, async (req, res) => {
  try {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    const result = await db.query(
      `SELECT c.*, sl.name AS store_name, sl.chain FROM store_flyer_candidates c
       JOIN store_locations sl ON sl.id = c.store_id
       WHERE c.status = $1 ORDER BY c.discovered_at DESC LIMIT 100`, [status]
    );
    res.json({ candidates: result.rows });
  } catch (error) {
    console.error('Error fetching flyer candidates:', error);
    res.status(500).json({ error: 'Failed to fetch candidates' });
  }
});

// Shared item sanitizer — approve-curated lists, discovery packets,
// rescan merges, and direct flyer entries all normalize through the
// extractor's own gate (scraped_data must never hold "Current price:
// $1.59" junk). Lives in flyerScraper so the deals read path can reuse it.
const cleanFlyerItems = (items) => sanitizeItems(items);

// Admin: approve a candidate — promotes it into store_flyers (live data)
// and teaches MDL. The admin may send a curated `items` list (per-item
// review); otherwise the whole scraped packet is kept + taught.
// Week defaults to the current Sun–Sat window when not specified.
router.post('/admin/flyers/candidates/:id/approve', isAdmin, async (req, res) => {
  try {
    const cand = await db.query('SELECT * FROM store_flyer_candidates WHERE id = $1', [req.params.id]);
    if (!cand.rows[0]) return res.status(404).json({ error: 'Candidate not found' });
    if (cand.rows[0].status !== 'pending') return res.status(400).json({ error: `Already ${cand.rows[0].status}` });
    const c = cand.rows[0];

    const reviewedItems = req.body.items !== undefined
      ? cleanFlyerItems(req.body.items)
      : cleanFlyerItems(c.items);

    const now = new Date();
    const sunday = new Date(now); sunday.setDate(now.getDate() - now.getDay());
    const saturday = new Date(sunday); saturday.setDate(sunday.getDate() + 6);
    const ws = req.body.week_start || sunday.toISOString().slice(0, 10);
    const we = req.body.week_end || saturday.toISOString().slice(0, 10);

    const ins = await db.query(
      `INSERT INTO store_flyers (store_id, week_start, week_end, flyer_url, pdf_url, scraped_data)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [c.store_id, ws, we, c.flyer_url || c.discovered_url, c.pdf_url, JSON.stringify(reviewedItems)]
    );
    await db.query(
      `UPDATE store_flyer_candidates SET status = 'approved', reviewed_at = NOW() WHERE id = $1`, [req.params.id]
    );

    // Approved items teach MDL — products, price history, categories.
    // Fire-and-forget so a teaching hiccup never blocks the approval.
    const storeRow = await db.query('SELECT name, chain FROM store_locations WHERE id = $1', [c.store_id]);
    const storeName = storeRow.rows[0]?.name || storeRow.rows[0]?.chain || null;
    teachFlyerItems(reviewedItems, storeName, ins.rows[0].id)
      .then((taught) => console.log(`[flyer-teach] candidate ${c.id}:`, JSON.stringify(taught)))
      .catch((e) => console.warn('[flyer-teach] failed (non-fatal):', e.message));

    res.status(201).json({ ...ins.rows[0], taught: { items: reviewedItems.length } });
  } catch (error) {
    console.error('Error approving candidate:', error);
    res.status(500).json({ error: 'Failed to approve candidate' });
  }
});

router.post('/admin/flyers/candidates/:id/reject', isAdmin, async (req, res) => {
  try {
    const r = await db.query(
      `UPDATE store_flyer_candidates SET status = 'rejected', reviewed_at = NOW()
       WHERE id = $1 AND status = 'pending' RETURNING id`, [req.params.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Candidate not found or already reviewed' });
    res.json({ message: 'Rejected' });
  } catch (error) {
    console.error('Error rejecting candidate:', error);
    res.status(500).json({ error: 'Failed to reject candidate' });
  }
});

// Admin: rescan a published flyer's source — re-scrapes the ad page,
// diffs against stored items, appends + teaches whatever's new. Lets the
// admin pull fresh data when the flyer updates mid-week or the first
// scrape was thin.
router.post('/admin/flyers/:id/rescan', isAdmin, async (req, res) => {
  try {
    const f = await db.query(
      `SELECT f.*, sl.name AS store_name, sl.chain FROM store_flyers f
       JOIN store_locations sl ON sl.id = f.store_id WHERE f.id = $1`, [req.params.id]
    );
    if (!f.rows[0]) return res.status(404).json({ error: 'Flyer not found' });
    const flyer = f.rows[0];
    const url = flyer.flyer_url || flyer.discovered_url;
    if (!url || !/^https?:\/\//i.test(url)) {
      return res.status(400).json({ error: 'This flyer has no source URL to rescan' });
    }

    const scraped = await scrapeFlyerUrl(url);
    const existing = cleanFlyerItems(flyer.scraped_data);
    const known = new Set(existing.map((i) => i.name.toLowerCase()));
    const fresh = cleanFlyerItems(scraped.items).filter((i) => !known.has(i.name.toLowerCase()));

    if (!fresh.length) {
      return res.json({ added: 0, total: existing.length, source: scraped.source,
        message: `No new items — source (${scraped.source}) still shows ${existing.length}` });
    }

    const merged = [...existing, ...fresh];
    await db.query('UPDATE store_flyers SET scraped_data = $2 WHERE id = $1',
      [flyer.id, JSON.stringify(merged)]);
    teachFlyerItems(fresh, flyer.store_name || flyer.chain, flyer.id)
      .catch((e) => console.warn('[flyer-teach] rescan failed (non-fatal):', e.message));

    res.json({ added: fresh.length, total: merged.length, source: scraped.source,
      items: fresh.slice(0, 10), message: `Found ${fresh.length} new item${fresh.length === 1 ? '' : 's'} — added + teaching MDL` });
  } catch (error) {
    console.error('Error rescanning flyer:', error.message);
    res.status(502).json({ error: `Rescan failed: ${error.message}` });
  }
});

// Admin: sanitize stored flyer data — re-runs every flyer's scraped_data
// and every pending candidate's items through the hardened item gate
// (kills glued-price/boilerplate rows already saved), then prunes the
// junk they previously taught MDL. One button repairs historical data.
router.post('/admin/flyers/sanitize', isAdmin, async (req, res) => {
  try {
    const flyers = await db.query('SELECT id, scraped_data FROM store_flyers WHERE scraped_data IS NOT NULL');
    let flyersTouched = 0, flyerItemsDropped = 0;
    for (const f of flyers.rows) {
      const wrapped = !Array.isArray(f.scraped_data);
      const raw = wrapped ? (f.scraped_data?.items || []) : f.scraped_data;
      const after = cleanFlyerItems(raw);
      if (after.length !== raw.length) {
        const payload = wrapped ? { ...f.scraped_data, items: after } : after;
        await db.query('UPDATE store_flyers SET scraped_data = $2 WHERE id = $1', [f.id, JSON.stringify(payload)]);
        flyersTouched += 1;
        flyerItemsDropped += raw.length - after.length;
      }
    }

    const cands = await db.query(`SELECT id, items FROM store_flyer_candidates WHERE status = 'pending'`);
    let candsTouched = 0, candItemsDropped = 0;
    for (const c of cands.rows) {
      const wrapped = !Array.isArray(c.items);
      const raw = wrapped ? (c.items?.items || []) : c.items;
      const after = cleanFlyerItems(raw);
      if (after.length !== raw.length) {
        const payload = wrapped ? { ...c.items, items: after } : after;
        await db.query('UPDATE store_flyer_candidates SET items = $2, item_count = $3 WHERE id = $1',
          [c.id, JSON.stringify(payload), after.length]);
        candsTouched += 1;
        candItemsDropped += raw.length - after.length;
      }
    }

    const pruned = await pruneFlyerJunk();
    res.json({
      flyersTouched, flyerItemsDropped, candidatesTouched: candsTouched,
      candidateItemsDropped: candItemsDropped, mdlPruned: pruned,
    });
  } catch (error) {
    console.error('Error sanitizing flyers:', error);
    res.status(500).json({ error: 'Sanitize failed' });
  }
});

// Flyers for one store — any authed user can read (weekly ads are shared).
router.get('/:storeId/flyers', async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM store_flyers WHERE store_id = $1 ORDER BY week_start DESC NULLS LAST, created_at DESC',
      [req.params.storeId]
    );
    res.json({ flyers: result.rows });
  } catch (error) {
    console.error('Error fetching store flyers:', error);
    res.status(500).json({ error: 'Failed to fetch flyers' });
  }
});

// Create a weekly-ad flyer — store owner or admin. items[] becomes
// scraped_data (the JSONB the MDL harvester + weekly-ads endpoint read).
router.post('/:storeId/flyers', async (req, res) => {
  try {
    const { storeId } = req.params;
    const { week_start, week_end, flyer_url, pdf_url, items } = req.body;
    if (!week_start || !week_end) {
      return res.status(400).json({ error: 'week_start and week_end are required' });
    }
    const store = await db.query(
      'SELECT user_id, created_by FROM store_locations WHERE id = $1', [storeId]
    );
    if (!store.rows[0]) return res.status(404).json({ error: 'Store not found' });
    const owner = store.rows[0].user_id || store.rows[0].created_by;
    if (owner !== req.user.id && !req.user.isAdmin) {
      return res.status(403).json({ error: 'Only the store owner or an admin can add flyers' });
    }

    const cleanItems = cleanFlyerItems(items);

    const result = await db.query(
      `INSERT INTO store_flyers (store_id, week_start, week_end, flyer_url, pdf_url, scraped_data)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [storeId, week_start, week_end, flyer_url || null, pdf_url || null,
       cleanItems.length ? JSON.stringify(cleanItems) : null]
    );

    // Direct entry is already human-reviewed — teach MDL the same way,
    // stamped with the flyer id so deleting it can unteach.
    const sName = await db.query('SELECT name, chain FROM store_locations WHERE id = $1', [storeId]);
    teachFlyerItems(cleanItems, sName.rows[0]?.name || sName.rows[0]?.chain || null, result.rows[0].id)
      .catch((e) => console.warn('[flyer-teach] failed (non-fatal):', e.message));

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error creating flyer:', error);
    res.status(500).json({ error: 'Failed to create flyer' });
  }
});

// Delete a flyer — store owner or admin.
router.delete('/:storeId/flyers/:flyerId', async (req, res) => {
  try {
    const { storeId, flyerId } = req.params;
    const store = await db.query(
      'SELECT user_id, created_by FROM store_locations WHERE id = $1', [storeId]
    );
    const owner = store.rows[0] && (store.rows[0].user_id || store.rows[0].created_by);
    if (owner !== req.user.id && !req.user.isAdmin) {
      return res.status(403).json({ error: 'Only the store owner or an admin can remove flyers' });
    }
    const result = await db.query(
      'DELETE FROM store_flyers WHERE id = $1 AND store_id = $2 RETURNING id', [flyerId, storeId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Flyer not found' });
    // Give back what the flyer taught MDL — its price rows, its share of
    // category learnings, and catalog products nothing else supports.
    unteachFlyer(parseInt(flyerId, 10))
      .then((u) => console.log(`[flyer-unteach] flyer ${flyerId}:`, JSON.stringify(u)))
      .catch(() => {});
    res.json({ message: 'Flyer removed — its MDL teaching was rolled back' });
  } catch (error) {
    console.error('Error deleting flyer:', error);
    res.status(500).json({ error: 'Failed to delete flyer' });
  }
});

router.get('/user', async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM store_locations WHERE created_by = $1 ORDER BY created_at DESC',
      [req.user.id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching user stores:', error);
    res.status(500).json({ error: 'Failed to fetch stores' });
  }
});

// Create a new store
router.post('/', async (req, res) => {
  const { name, chain, area_code, city, state, zip_code } = req.body;

  if (!name) {
    return res.status(400).json({ error: 'Store name is required' });
  }

  try {
    // Smart resolve: exact -> learned alias -> strong fuzzy. A hit
    // returns the existing store and records the typed form as a pending
    // variant for the A/B review pipeline instead of duplicating.
    const resolved = await resolveStore(req.user.id, name);
    if (resolved && resolved.via !== 'exact') {
      const canon = resolved.store.name || resolved.store.store_name;
      if (normName(name) !== normName(canon)) {
        learnTerm('store', name, canon, req.user.id); // fire-and-forget
      }
      return res.status(200).json(resolved.store);
    }
    // Dedupe on normalized name+city+state within the caller's visible
    // set — returns the existing row instead of creating
    // "walmart"/"Walmart " dupes (mirrors POST /api/mdl/stores and the
    // uq_store_locations_norm unique index).
    const existing = await db.query(`
      SELECT * FROM store_locations
      WHERE lower(btrim(COALESCE(name, store_name, ''))) = lower(btrim($1))
        AND lower(btrim(COALESCE(city, ''))) = lower(btrim(COALESCE($2, '')))
        AND lower(btrim(COALESCE(state, ''))) = lower(btrim(COALESCE($3, '')))
        AND (user_id = $4 OR user_id IS NULL OR is_public = true)
      ORDER BY created_at ASC LIMIT 1
    `, [String(name).trim(), city, state, req.user.id]);
    if (existing.rows.length) return res.status(200).json(existing.rows[0]);

    try {
      const result = await db.query(
        `INSERT INTO store_locations (name, store_name, chain, chain_name, area_code, city, state, zip_code, user_id, created_by)
         VALUES ($1, $1, $2, $2, $3, $4, $5, $6, $7, $7)
         RETURNING *`,
        [name, chain, area_code, city, state, zip_code, req.user.id]
      );
      // Seed the term pool so future spelling variants can map to this name
      learnTerm('store', name, name, req.user.id);
      res.json(result.rows[0]);
    } catch (insertErr) {
      // Lost the check-then-insert race against uq_store_locations_norm —
      // the row now exists, so just hand it back.
      if (insertErr.code === '23505') {
        const dupe = await db.query(
          `SELECT * FROM store_locations
           WHERE lower(btrim(COALESCE(name, store_name, ''))) = lower(btrim($1))
             AND lower(btrim(COALESCE(city, ''))) = lower(btrim(COALESCE($2, '')))
             AND lower(btrim(COALESCE(state, ''))) = lower(btrim(COALESCE($3, '')))
             AND (user_id = $4 OR user_id IS NULL OR is_public = true)
           ORDER BY created_at ASC LIMIT 1`,
          [String(name).trim(), city, state, req.user.id]
        );
        if (dupe.rows.length) return res.status(200).json(dupe.rows[0]);
      }
      throw insertErr;
    }
  } catch (error) {
    console.error('Error creating store:', error);
    res.status(500).json({ error: 'Failed to create store' });
  }
});

// Delete a store
router.delete('/:storeId', async (req, res) => {
  const { storeId } = req.params;

  try {
    const result = await db.query(
      'DELETE FROM store_locations WHERE id = $1 AND (user_id = $2 OR created_by = $2) RETURNING id',
      [storeId, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Store not found' });
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting store:', error);
    res.status(500).json({ error: 'Failed to delete store' });
  }
});

// Search stores by location (GPS coordinates)
router.get('/nearby', async (req, res) => {
  const { lat, lng, radius = 10 } = req.query;

  if (!lat || !lng) {
    return res.status(400).json({ error: 'Latitude and longitude required' });
  }

  try {
    // Calculate distance using Haversine formula in SQL
    // radius is in miles
    const result = await db.query(
      `SELECT *,
              (3959 * acos(
                cos(radians($1)) * cos(radians(latitude)) *
                cos(radians(longitude) - radians($2)) +
                sin(radians($1)) * sin(radians(latitude))
              )) AS distance
       FROM store_locations
       WHERE (3959 * acos(
                cos(radians($1)) * cos(radians(latitude)) *
                cos(radians(longitude) - radians($2)) +
                sin(radians($1)) * sin(radians(latitude))
              )) <= $3
       ORDER BY distance
       LIMIT 20`,
      [parseFloat(lat), parseFloat(lng), parseFloat(radius)]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error searching nearby stores:', error);
    res.status(500).json({ error: 'Failed to search stores' });
  }
});

// Search stores by address/ZIP/city
router.get('/search', async (req, res) => {
  const { q } = req.query;

  if (!q) {
    return res.status(400).json({ error: 'Search query required' });
  }

  try {
    const result = await db.query(
      `SELECT *
       FROM store_locations
       WHERE name ILIKE $1
          OR area_code ILIKE $1
          OR city ILIKE $1
          OR zip_code ILIKE $1
          OR state ILIKE $1
       ORDER BY COALESCE(chain, chain_name, store_chain), name
       LIMIT 50`,
      [`%${q}%`]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error searching stores:', error);
    res.status(500).json({ error: 'Failed to search stores' });
  }
});

// Get user's favorite stores
router.get('/favorites', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT sl.*, ufs.nickname, ufs.is_default
       FROM user_favorite_stores ufs
       JOIN store_locations sl ON ufs.store_location_id = sl.id
       WHERE ufs.user_id = $1
       ORDER BY ufs.is_default DESC, sl.name`,
      [req.user.id]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching favorite stores:', error);
    res.status(500).json({ error: 'Failed to fetch favorites' });
  }
});

// Add store to favorites
router.post('/favorites', async (req, res) => {
  const { store_location_id, nickname, is_default } = req.body;

  try {
    // If setting as default, unset other defaults first
    if (is_default) {
      await db.query(
        'UPDATE user_favorite_stores SET is_default = FALSE WHERE user_id = $1',
        [req.user.id]
      );
    }

    const result = await db.query(
      `INSERT INTO user_favorite_stores (user_id, store_location_id, nickname, is_default)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, store_location_id) 
       DO UPDATE SET nickname = $3, is_default = $4
       RETURNING *`,
      [req.user.id, store_location_id, nickname, is_default || false]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error adding favorite store:', error);
    res.status(500).json({ error: 'Failed to add favorite' });
  }
});

// Remove store from favorites
router.delete('/favorites/:storeLocationId', async (req, res) => {
  try {
    await db.query(
      'DELETE FROM user_favorite_stores WHERE user_id = $1 AND store_location_id = $2',
      [req.user.id, req.params.storeLocationId]
    );

    res.json({ message: 'Store removed from favorites' });
  } catch (error) {
    console.error('Error removing favorite:', error);
    res.status(500).json({ error: 'Failed to remove favorite' });
  }
});

// Get item prices for a specific store
router.get('/:storeId/prices', async (req, res) => {
  const { storeId } = req.params;
  const { search } = req.query;

  try {
    let query = `
      SELECT *
      FROM store_item_prices
      WHERE store_location_id = $1
    `;
    const params = [storeId];

    if (search) {
      query += ` AND item_name ILIKE $2`;
      params.push(`%${search}%`);
    }

    query += ` ORDER BY item_name LIMIT 100`;

    const result = await db.query(query, params);
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching store prices:', error);
    res.status(500).json({ error: 'Failed to fetch prices' });
  }
});

// Get price for specific item at store
router.get('/:storeId/prices/:itemName', async (req, res) => {
  const { storeId, itemName } = req.params;

  try {
    const result = await db.query(
      `SELECT *
       FROM store_item_prices
       WHERE store_location_id = $1
         AND LOWER(item_name) = LOWER($2)
       ORDER BY last_updated DESC
       LIMIT 1`,
      [storeId, itemName]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Price not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error fetching item price:', error);
    res.status(500).json({ error: 'Failed to fetch price' });
  }
});

// Update item price (manual entry or API sync)
router.post('/:storeId/prices', async (req, res) => {
  const { storeId } = req.params;
  const {
    item_name,
    upc,
    price,
    sale_price,
    unit,
    size,
    brand,
    on_sale,
    sale_start_date,
    sale_end_date,
    aisle_number,
    aisle_name,
    in_stock,
    source = 'manual'
  } = req.body;

  try {
    const result = await db.query(
      `INSERT INTO store_item_prices 
       (store_location_id, item_name, upc, price, sale_price, unit, size, brand, 
        on_sale, sale_start_date, sale_end_date, aisle_number, aisle_name, in_stock, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       ON CONFLICT (store_location_id, item_name) 
       DO UPDATE SET 
         price = $4,
         sale_price = $5,
         on_sale = $9,
         sale_start_date = $10,
         sale_end_date = $11,
         aisle_number = $12,
         aisle_name = $13,
         in_stock = $14,
         last_updated = CURRENT_TIMESTAMP
       RETURNING *`,
      [storeId, item_name, upc, price, sale_price, unit, size, brand,
       on_sale, sale_start_date, sale_end_date, aisle_number, aisle_name, in_stock, source]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error updating price:', error);
    res.status(500).json({ error: 'Failed to update price' });
  }
});

// Get weekly ad items (on sale)
router.get('/:storeId/weekly-ad', async (req, res) => {
  const { storeId } = req.params;

  try {
    const result = await db.query(
      `SELECT *
       FROM store_item_prices
       WHERE store_location_id = $1
         AND on_sale = TRUE
         AND (sale_end_date IS NULL OR sale_end_date >= CURRENT_DATE)
       ORDER BY sale_price ASC
       LIMIT 100`,
      [storeId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching weekly ad:', error);
    res.status(500).json({ error: 'Failed to fetch weekly ad' });
  }
});

// Get aisles for a specific store
router.get('/:storeId/aisles', async (req, res) => {
  const { storeId } = req.params;

  try {
    const aisles = await db.query(
      `SELECT sa.id, sa.aisle_number, sa.aisle_name, sa.display_order,
              array_agg(ac.category_name) as categories
       FROM store_aisles sa
       LEFT JOIN aisle_categories ac ON sa.id = ac.store_aisle_id
       WHERE sa.store_location_id = $1
       GROUP BY sa.id, sa.aisle_number, sa.aisle_name, sa.display_order
       ORDER BY sa.display_order, sa.aisle_number`,
      [storeId]
    );

    res.json(aisles.rows);
  } catch (error) {
    console.error('Error fetching store aisles:', error);
    res.status(500).json({ error: 'Failed to fetch aisles' });
  }
});

// Add/update aisle for a store
router.post('/:storeId/aisles', async (req, res) => {
  const { storeId } = req.params;
  const { aisle_number, aisle_name, categories, display_order } = req.body;

  try {
    // Insert or update aisle
    const aisleResult = await db.query(
      `INSERT INTO store_aisles (store_location_id, aisle_number, aisle_name, display_order)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (store_location_id, aisle_number)
       DO UPDATE SET aisle_name = $3, display_order = $4
       RETURNING id`,
      [storeId, aisle_number, aisle_name, display_order || 0]
    );

    const aisleId = aisleResult.rows[0].id;

    // Delete existing categories
    await db.query('DELETE FROM aisle_categories WHERE store_aisle_id = $1', [aisleId]);

    // Insert new categories
    if (categories && categories.length > 0) {
      const categoryValues = categories.map((cat, idx) => `($1, $${idx + 2})`).join(',');
      const categoryParams = [aisleId, ...categories];
      await db.query(
        `INSERT INTO aisle_categories (store_aisle_id, category_name) VALUES ${categoryValues}`,
        categoryParams
      );

      // Feed configured category→aisle mappings into the MDL prediction layer
      // so "Most Likely Aisle" reflects the user's configured layout.
      try {
        for (const cat of categories) {
          await db.query(
            `INSERT INTO mdl_category_aisles (category, store_id, aisle_number, item_count, last_updated)
             VALUES ($1, $2, $3, 1, NOW())
             ON CONFLICT (category, store_id, aisle_number)
             DO UPDATE SET last_updated = NOW()`,
            [cat, storeId, aisle_number]
          );
        }
      } catch (mdlErr) {
        console.warn('MDL category-aisle sync skipped:', mdlErr.message);
      }
    }

    res.json({ success: true, aisleId });
  } catch (error) {
    console.error('Error saving aisle:', error);
    res.status(500).json({ error: 'Failed to save aisle' });
  }
});

// Bulk-replace a store's aisle configuration — one call, one transaction.
// The per-aisle POST upserts but can never delete, so the config panel
// uses this: removed aisles actually go away, and a partial failure
// doesn't leave a half-saved layout.
router.put('/:storeId/aisles', async (req, res) => {
  const { storeId } = req.params;
  const { aisles } = req.body;

  if (!Array.isArray(aisles)) {
    return res.status(400).json({ error: 'aisles must be an array' });
  }

  const client = await db.pool.connect();
  const q = (text, params) => client.query(text, params);

  try {
    await client.query('BEGIN');

    // Wipe the store's aisles + their category mappings
    await q(
      `DELETE FROM aisle_categories WHERE store_aisle_id IN
         (SELECT id FROM store_aisles WHERE store_location_id = $1)`,
      [storeId]
    );
    await q('DELETE FROM store_aisles WHERE store_location_id = $1', [storeId]);

    let saved = 0;
    for (const aisle of aisles) {
      const num = (aisle.aisle_number || '').toString().trim();
      if (!num) continue; // numberless rows are UI drafts — never persisted
      const aisleResult = await q(
        `INSERT INTO store_aisles (store_location_id, aisle_number, aisle_name, display_order)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [storeId, num, aisle.aisle_name || null, aisle.display_order || 0]
      );
      const aisleId = aisleResult.rows[0].id;
      const cats = Array.isArray(aisle.categories) ? aisle.categories.filter(Boolean) : [];
      for (const cat of cats) {
        await q('INSERT INTO aisle_categories (store_aisle_id, category_name) VALUES ($1, $2)', [aisleId, cat]);
        await q(
          `INSERT INTO mdl_category_aisles (category, store_id, aisle_number, item_count, last_updated)
           VALUES ($1, $2, $3, 1, NOW())
           ON CONFLICT (category, store_id, aisle_number)
           DO UPDATE SET last_updated = NOW()`,
          [cat, storeId, num]
        ).catch(() => {});
      }
      saved++;
    }

    await client.query('COMMIT');
    res.json({ success: true, saved });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error bulk-saving aisles:', error);
    res.status(500).json({ error: 'Failed to save aisle configuration' });
  } finally {
    client.release();
  }
});

// Get aisle for a specific category at a store
router.get('/:storeId/category/:categoryName/aisle', async (req, res) => {
  const { storeId, categoryName } = req.params;

  try {
    const result = await db.query(
      `SELECT sa.aisle_number, sa.aisle_name
       FROM store_aisles sa
       JOIN aisle_categories ac ON sa.id = ac.store_aisle_id
       WHERE sa.store_location_id = $1 AND ac.category_name = $2
       LIMIT 1`,
      [storeId, categoryName]
    );

    if (result.rows.length > 0) {
      res.json(result.rows[0]);
    } else {
      res.status(404).json({ error: 'Aisle not found for category' });
    }
  } catch (error) {
    console.error('Error fetching aisle for category:', error);
    res.status(500).json({ error: 'Failed to fetch aisle' });
  }
});

// Compare prices for a batch of item names across all saved store prices.
// Used by the shopping-list StorePriceBadge. Body: { items: ["milk", "bread"] }
router.post('/prices/compare', async (req, res) => {
  const { items } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.json({ prices: {} });
  }

  const names = [...new Set(
    items.map(n => String(n).toLowerCase().trim()).filter(Boolean)
  )].slice(0, 100);

  try {
    const result = await db.query(
      `SELECT LOWER(sip.item_name) AS item_name,
              COALESCE(sl.name, sl.store_name) AS store_name,
              COALESCE(sl.chain, sl.chain_name, sl.store_chain) AS chain,
              sip.price, sip.sale_price, sip.on_sale
       FROM store_item_prices sip
       JOIN store_locations sl ON sip.store_location_id = sl.id
       WHERE LOWER(sip.item_name) = ANY($1)`,
      [names]
    );

    const prices = {};
    for (const r of result.rows) {
      (prices[r.item_name] ||= []).push({
        store_name: r.store_name,
        chain: r.chain,
        price: r.price != null ? parseFloat(r.price) : null,
        sale_price: r.sale_price != null ? parseFloat(r.sale_price) : null,
        on_sale: r.on_sale === true
      });
    }

    res.json({ prices });
  } catch (error) {
    console.error('Error comparing store prices:', error);
    res.status(500).json({ error: 'Failed to compare prices' });
  }
});

// ============================================================================
// STORE DEALS + DIGITAL COUPONS
// ============================================================================

// Get active deals for a store (camelCase aliases match the frontend's
// deal.itemName / deal.savings / deal.validUntil shape)
router.get('/:storeId/deals', async (req, res) => {
  const { storeId } = req.params;
  const { includeExpired } = req.query;

  try {
    const result = await db.query(
      `SELECT id, item_name AS "itemName", category,
              original_price AS "originalPrice", sale_price AS "salePrice",
              savings, unit, deal_type AS "dealType",
              valid_from AS "validFrom", valid_until AS "validUntil",
              description, image_url AS "imageUrl"
       FROM store_deals
       WHERE store_id = $1
         ${includeExpired === 'true' ? '' : 'AND valid_until >= NOW()'}
       ORDER BY savings DESC NULLS LAST
       LIMIT 200`,
      [storeId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching store deals:', error);
    res.status(500).json({ error: 'Failed to fetch deals' });
  }
});

// Create/update a deal (store owner or admin only)
router.post('/:storeId/deals', async (req, res) => {
  const { storeId } = req.params;
  const {
    itemName, category, originalPrice, salePrice, unit,
    dealType = 'weekly', validFrom, validUntil, description, imageUrl
  } = req.body;

  if (!itemName || !salePrice || !validUntil) {
    return res.status(400).json({ error: 'itemName, salePrice, and validUntil are required' });
  }

  try {
    const store = await db.query(
      'SELECT user_id, created_by FROM store_locations WHERE id = $1', [storeId]
    );
    if (!store.rows[0]) {
      return res.status(404).json({ error: 'Store not found' });
    }
    const owner = store.rows[0].user_id || store.rows[0].created_by;
    if (owner !== req.user.id && !req.user.isAdmin) {
      return res.status(403).json({ error: 'Only the store owner can add deals' });
    }

    const savings = originalPrice != null ? +(originalPrice - salePrice).toFixed(2) : null;
    const result = await db.query(
      `INSERT INTO store_deals
        (store_id, item_name, category, original_price, sale_price, savings,
         unit, deal_type, valid_from, valid_until, description, image_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [storeId, itemName, category || null, originalPrice ?? null, salePrice,
       savings, unit || null, dealType, validFrom || null, validUntil,
       description || null, imageUrl || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error creating deal:', error);
    res.status(500).json({ error: 'Failed to create deal' });
  }
});

// Get active digital coupons for a store
router.get('/:storeId/coupons', async (req, res) => {
  const { storeId } = req.params;

  try {
    const result = await db.query(
      `SELECT c.id, c.coupon_code AS "couponCode", c.item_name AS "itemName",
              c.category, c.discount_amount AS "discountAmount",
              c.discount_percent AS "discountPercent",
              c.min_purchase AS "minPurchase", c.max_discount AS "maxDiscount",
              c.valid_from AS "validFrom", c.valid_until AS "validUntil",
              c.usage_limit AS "usageLimit", c.description, c.terms,
              (uc.id IS NOT NULL) AS "isClipped"
       FROM digital_coupons c
       LEFT JOIN user_coupons uc
         ON uc.coupon_id = c.id AND uc.user_id = $2
       WHERE c.store_id = $1 AND c.valid_until >= NOW()
       ORDER BY c.discount_amount DESC NULLS LAST, c.discount_percent DESC NULLS LAST`,
      [storeId, req.user.id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching coupons:', error);
    res.status(500).json({ error: 'Failed to fetch coupons' });
  }
});

// Get the user's clipped coupons (digital wallet)
router.get('/coupons/clipped', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT uc.id AS "clipId", uc.clipped_at AS "clippedAt",
              uc.used_at AS "usedAt", uc.list_id AS "listId",
              c.id, c.store_id AS "storeId", c.coupon_code AS "couponCode",
              c.item_name AS "itemName", c.category,
              c.discount_amount AS "discountAmount",
              c.discount_percent AS "discountPercent",
              c.valid_until AS "validUntil", c.description,
              COALESCE(sl.name, sl.store_name) AS "storeName"
       FROM user_coupons uc
       JOIN digital_coupons c ON uc.coupon_id = c.id
       LEFT JOIN store_locations sl ON c.store_id = sl.id
       WHERE uc.user_id = $1
       ORDER BY uc.used_at IS NOT NULL, uc.clipped_at DESC`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching clipped coupons:', error);
    res.status(500).json({ error: 'Failed to fetch clipped coupons' });
  }
});

// Clip a coupon to the user's wallet
router.post('/coupons/:couponId/clip', async (req, res) => {
  const { couponId } = req.params;
  const { listId } = req.body;

  try {
    const coupon = await db.query(
      'SELECT id FROM digital_coupons WHERE id = $1 AND valid_until >= NOW()',
      [couponId]
    );
    if (!coupon.rows[0]) {
      return res.status(404).json({ error: 'Coupon not found or expired' });
    }

    const result = await db.query(
      `INSERT INTO user_coupons (user_id, coupon_id, list_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, coupon_id) DO NOTHING
       RETURNING *`,
      [req.user.id, couponId, listId || null]
    );
    res.status(201).json(result.rows[0] || { clipped: true });
  } catch (error) {
    console.error('Error clipping coupon:', error);
    res.status(500).json({ error: 'Failed to clip coupon' });
  }
});

// Unclip a coupon
router.delete('/coupons/:couponId/clip', async (req, res) => {
  try {
    await db.query(
      'DELETE FROM user_coupons WHERE user_id = $1 AND coupon_id = $2',
      [req.user.id, req.params.couponId]
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Error unclipping coupon:', error);
    res.status(500).json({ error: 'Failed to unclip coupon' });
  }
});

module.exports = router;
