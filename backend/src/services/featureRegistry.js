// ============================================================================
// featureRegistry — canonical wiki↔flag registry. Every Feature Wiki entry
// maps to a flag row so every documented feature is flaggable. `key` is the
// feature_key used by the evaluator; `wikiKey` matches the entry id in
// frontend/src/components/admin/featureWiki.js. Entries that already existed
// keep their historical keys; wiki-only entries get `wiki.<id>` keys.
// ============================================================================

const REGISTRY = [
  // Core app
  { key: 'dashboard_widgets', wikiKey: 'dashboard', name: 'Dashboard & Widgets', category: 'core', state: 'live' },
  { key: 'shopping_lists', wikiKey: 'shopping-lists', name: 'Shopping Lists', category: 'core', state: 'live' },
  { key: 'staging_area', wikiKey: 'staging', name: 'Staging Area (Unpack)', category: 'core', state: 'live' },
  { key: 'kitchen_inventory', wikiKey: 'pantry', name: 'Pantry / Home Inventory', category: 'core', state: 'live' },
  { key: 'recipes', wikiKey: 'recipes', name: 'Recipes & Import', category: 'core', state: 'live' },
  { key: 'statistics', wikiKey: 'statistics', name: 'Statistics Page', category: 'core', state: 'live' },
  { key: 'xp_leveling', wikiKey: 'xp', name: 'XP & Leveling', category: 'core', state: 'live' },
  { key: 'budget_tracker', wikiKey: 'budget', name: 'Budget Tracker', category: 'core', state: 'live' },

  // Personalization
  { key: 'mdl', wikiKey: 'mdl', name: 'MDL — Master Data Learning', category: 'core', state: 'live' },
  { key: 'price_tracking', wikiKey: 'price-training', name: 'Price Training', category: 'premium', state: 'premium' },
  { key: 'feature_flags', wikiKey: 'feature-flags', name: 'Feature Flags & Limits', category: 'admin', state: 'admin_testing' },
  { key: 'cosmetics', wikiKey: 'cosmetics', name: 'Cosmetics & Themes', category: 'core', state: 'live' },
  { key: 'quick_login', wikiKey: 'quick-login', name: 'Quick Login & Pin Pads', category: 'core', state: 'live' },

  // Deals & ads
  { key: 'store_locations', wikiKey: 'store-locations', name: 'Store Locations', category: 'core', state: 'live' },
  { key: 'store_deals', wikiKey: 'store-deals', name: 'Store Deals & Coupons', category: 'core', state: 'live' },
  { key: 'weekly_ads', wikiKey: 'weekly-ads', name: 'Weekly Ads (Flyers)', category: 'core', state: 'live' },
  { key: 'deals_widget', wikiKey: 'deals-widget', name: 'Deals & Weekly Ads Widget', category: 'core', state: 'beta' },

  // Beta program
  { key: 'beta_pins', wikiKey: 'beta-pins', name: 'Beta Pins', category: 'beta', state: 'beta' },
  { key: 'beta_viewer', wikiKey: 'beta-viewer', name: 'Beta / Admin Viewer', category: 'beta', state: 'beta' },
  { key: 'btcs_chat', wikiKey: 'btcs', name: 'BTCS Chat', category: 'beta', state: 'beta' },
  { key: 'beta_backup', wikiKey: 'beta-backup', name: 'Beta Backup & Export', category: 'admin', state: 'admin_testing' },

  // Usage learning
  { key: 'usage_learning', wikiKey: 'learning-pipeline', name: 'Usage Learning Pipeline', category: 'admin', state: 'admin_testing' },
  { key: 'learning_digest', wikiKey: 'learning-digest', name: 'Learning Digest View', category: 'admin', state: 'admin_testing' },
  { key: 'learning_analytics', wikiKey: 'learning-analytics', name: 'Learning Analytics View', category: 'admin', state: 'admin_testing' },
  { key: 'learning_users', wikiKey: 'learning-users', name: 'Learning Users & Cohort Views', category: 'admin', state: 'admin_testing' },
  { key: 'training_queue', wikiKey: 'training-queue', name: 'Training Queue', category: 'admin', state: 'admin_testing' },
  { key: 'learning_controls', wikiKey: 'learning-controls', name: 'Learning Controls View', category: 'admin', state: 'admin_testing' },
  { key: 'learning_guide', wikiKey: 'learning-guide', name: 'Learning Guide View', category: 'admin', state: 'admin_testing' },

  // Admin tools
  { key: 'admin_rail', wikiKey: 'admin-rail', name: 'Admin Rail & Float Panels', category: 'admin', state: 'admin_testing' },
  { key: 'admin_context_menu', wikiKey: 'context-panel', name: 'Admin Context Menu', category: 'admin', state: 'admin_testing' },
  { key: 'ntfy_notifications', wikiKey: 'ntfy', name: 'ntfy Notifications', category: 'admin', state: 'live' },
  { key: 'error_log', wikiKey: 'error-log', name: 'Error Log & App Errors', category: 'admin', state: 'admin_testing' },
  { key: 'ip_guard', wikiKey: 'ip-guard', name: 'IP Bans & Probe Guard', category: 'admin', state: 'admin_testing' },
  { key: 'git_panel', wikiKey: 'git-panel', name: 'Git Integration', category: 'admin', state: 'admin_testing' },
  { key: 'audit_log', wikiKey: 'audit-log', name: 'Admin Audit Log', category: 'admin', state: 'admin_testing' },
  { key: 'feature_wiki', wikiKey: 'feature-wiki', name: 'Feature Wiki', category: 'admin', state: 'admin_testing' },
  // Gate for the retired /admin pages — everything moved to the rail.
  // Disabled by default; flip to admin_testing in the wiki Flags tab to
  // verify a legacy page, then back to disabled.
  { key: 'legacy_admin_pages', wikiKey: null, name: 'Legacy Admin Pages', category: 'admin', state: 'disabled' },
];

// wikiKey → feature_key lookups both directions
const byWikiKey = new Map(REGISTRY.map((r) => [r.wikiKey, r]));
const byKey = new Map(REGISTRY.map((r) => [r.key, r]));

/**
 * Upsert a flag row for every registry entry missing from feature_flags,
 * and backfill wiki_key on rows that already exist (matched by key).
 * Idempotent — safe to run at boot and via the admin sync endpoint.
 */
const syncWikiFlags = async (db) => {
  let created = 0;
  let linked = 0;
  for (const entry of REGISTRY) {
    const existing = await db.query(
      'SELECT id, wiki_key FROM feature_flags WHERE feature_key = $1',
      [entry.key]
    );
    if (existing.rows.length === 0) {
      await db.query(
        `INSERT INTO feature_flags (feature_key, feature_name, description, category, state, wiki_key, is_enabled)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (feature_key) DO NOTHING`,
        [entry.key, entry.name, `Feature wiki: ${entry.wikiKey}`, entry.category, entry.state, entry.wikiKey, entry.state !== 'disabled']
      );
      created += 1;
    } else if (existing.rows[0].wiki_key !== entry.wikiKey) {
      await db.query(
        'UPDATE feature_flags SET wiki_key = $1 WHERE feature_key = $2',
        [entry.wikiKey, entry.key]
      );
      linked += 1;
    }
  }
  return { created, linked, total: REGISTRY.length };
};

module.exports = { REGISTRY, byWikiKey, byKey, syncWikiFlags };
