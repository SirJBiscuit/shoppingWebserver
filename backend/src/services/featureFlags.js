// ============================================================================
// featureFlags — the unified feature-access evaluator. One decision function
// used by the flags endpoint, the requireFeature middleware and any service
// that needs to gate behavior.
//
// Flag lifecycle states (feature_flags.state):
//   disabled      — off for everyone (hard kill, overrides still apply)
//   admin_testing — admins only (preview before release)
//   beta          — admins + beta testers
//   live          — everyone who meets min_tier + legacy gates
//   premium       — live but tier-gated (is_premium, min_tier/required tier)
//   deprecated    — hidden from everyone except admins (sunsetting)
//
// Overrides (feature_flag_overrides) target a user id or a group
// (admins, beta_testers, premium_users, free_users, guests) with
// effect allow|deny. Deny beats allow; overrides beat state/tier gates.
// ============================================================================

const db = require('../database/db');

// Column introspection — prod DBs can be partially migrated (a newer column
// missing on an older schema). A missing-column SELECT 500s /api/features/
// flags, and every requireFeature-gated route then denies (the sounds 403
// cascade). Select only columns that exist; missing props fall through to
// evaluate()'s defaults. Cached per process — columns change only at boot.
const tableCols = (() => {
  const cache = new Map();
  return async (table, wanted) => {
    if (!cache.has(table)) {
      const { rows } = await db.query(
        'SELECT column_name FROM information_schema.columns WHERE table_name = $1', [table]
      );
      cache.set(table, new Set(rows.map((r) => r.column_name)));
    }
    const cols = cache.get(table);
    return wanted.filter((c) => cols.has(c));
  };
})();

const STATES = ['disabled', 'admin_testing', 'beta', 'live', 'premium', 'deprecated'];
const GROUPS = ['admins', 'beta_testers', 'premium_users', 'free_users', 'guests'];

const TIER_HIERARCHY = { guest: 0, free: 1, premium: 2 };

const STATE_META = {
  disabled:      { label: 'Disabled',      desc: 'Off for everyone' },
  admin_testing: { label: 'Admin testing', desc: 'Admins only — preview before release' },
  beta:          { label: 'Beta',          desc: 'Admins + beta testers' },
  live:          { label: 'Live',          desc: 'Everyone who meets the tier requirement' },
  premium:       { label: 'Premium',       desc: 'Live for premium-tier users only' },
  deprecated:    { label: 'Deprecated',    desc: 'Hidden from everyone except admins' },
};

/** Load the user context used by every access check. */
const userCtx = async (userId) => {
  const cols = await tableCols('users',
    ['id', 'subscription_tier', 'is_guest', 'is_beta_tester', 'is_admin']);
  const { rows } = await db.query(
    `SELECT ${cols.join(', ')} FROM users WHERE id = $1`,
    [userId]
  );
  const u = rows[0];
  if (!u) return null;
  return {
    id: u.id,
    isAdmin: u.is_admin === true,
    isBeta: u.is_beta_tester === true,
    isGuest: u.is_guest === true,
    tier: u.is_guest ? 'guest' : (u.subscription_tier || 'free'),
    tierLevel: TIER_HIERARCHY[u.is_guest ? 'guest' : (u.subscription_tier || 'free')] || 0,
  };
};

/** Which override groups a user belongs to. */
const userGroups = (ctx) => {
  const g = [];
  if (ctx.isAdmin) g.push('admins');
  if (ctx.isBeta) g.push('beta_testers');
  if (ctx.isGuest) g.push('guests');
  if (!ctx.isGuest) g.push(ctx.tier === 'premium' ? 'premium_users' : 'free_users');
  return g;
};

/**
 * Evaluate access for one flag row + its override rows.
 * Returns { allowed, reason } — reason explains the gate that decided,
 * which the Flags view surfaces per user.
 */
const evaluate = (ctx, flag, overrides) => {
  if (!ctx) return { allowed: false, reason: 'no_user' };

  // 1. Overrides — deny wins, then allow (before any state/tier gate except
  //    nothing: overrides intentionally beat the disabled kill-switch too,
  //    letting an admin grant a feature to a specific user while it's off).
  const groups = new Set(userGroups(ctx));
  const mine = overrides.filter((o) =>
    (o.target_type === 'user' && o.target === String(ctx.id)) ||
    (o.target_type === 'group' && groups.has(o.target))
  );
  if (mine.some((o) => o.effect === 'deny')) return { allowed: false, reason: 'override_deny' };
  if (mine.some((o) => o.effect === 'allow')) return { allowed: true, reason: 'override_allow' };

  // 2. State gate.
  const state = flag.state || (flag.is_enabled === false ? 'disabled' : flag.is_limbo ? 'deprecated' : 'live');
  switch (state) {
    case 'disabled':
      return { allowed: false, reason: 'disabled' };
    case 'admin_testing':
      return ctx.isAdmin ? { allowed: true, reason: 'admin_testing' } : { allowed: false, reason: 'admin_testing' };
    case 'beta':
      return (ctx.isAdmin || ctx.isBeta)
        ? { allowed: true, reason: 'beta' }
        : { allowed: false, reason: 'beta' };
    case 'deprecated':
      return ctx.isAdmin ? { allowed: true, reason: 'deprecated_admin' } : { allowed: false, reason: 'deprecated' };
    case 'premium': {
      if (ctx.isAdmin) return { allowed: true, reason: 'admin_always' };
      const minTier = TIER_HIERARCHY[flag.min_tier || 'premium'] || 0;
      return ctx.tierLevel >= minTier
        ? { allowed: true, reason: 'premium_tier' }
        : { allowed: false, reason: 'premium_tier' };
    }
    default:
      break; // 'live' and unknown states fall through to legacy gates
  }

  // 3. Legacy gates that still apply within 'live'.
  if (ctx.isAdmin) return { allowed: true, reason: 'admin_always' };
  if (flag.admin_only) return { allowed: false, reason: 'admin_only' };
  if (ctx.isBeta && flag.beta_default === true) return { allowed: true, reason: 'beta_default' };
  if (ctx.isBeta && flag.beta_default === false) return { allowed: false, reason: 'beta_default' };
  if (ctx.isBeta && flag.hide_from_beta) return { allowed: false, reason: 'hide_from_beta' };

  const minTier = TIER_HIERARCHY[flag.min_tier] || 0;
  return ctx.tierLevel >= minTier
    ? { allowed: true, reason: 'tier' }
    : { allowed: false, reason: 'tier' };
};

/** Fetch a flag + overrides and evaluate for a user. */
const canAccess = async (userId, featureKey) => {
  const ctx = await userCtx(userId);
  if (!ctx) return false;
  const flagRes = await db.query('SELECT * FROM feature_flags WHERE feature_key = $1', [featureKey]);
  if (flagRes.rows.length === 0) return true; // unflagged features stay open
  const ovRes = await db.query(
    'SELECT target_type, target, effect FROM feature_flag_overrides WHERE feature_key = $1',
    [featureKey]
  ).catch(() => ({ rows: [] }));
  return evaluate(ctx, flagRes.rows[0], ovRes.rows).allowed;
};

/** All flags evaluated for a user — powers GET /flags. */
const featuresForUser = async (userId) => {
  const ctx = await userCtx(userId);
  if (!ctx) return { features: [], ctx: null };
  const flagCols = await tableCols('feature_flags', [
    'feature_key', 'feature_name', 'description', 'category', 'min_tier', 'state',
    'is_premium', 'premium_config', 'wiki_key', 'is_enabled', 'is_limbo',
    'hide_from_beta', 'admin_only', 'beta_default', 'icon', 'display_order',
  ]);
  if (!flagCols.includes('feature_key')) return { features: [], ctx };
  const orderCols = ['category', 'display_order', 'feature_name'].filter((c) => flagCols.includes(c));
  const flags = (await db.query(
    `SELECT ${flagCols.join(', ')} FROM feature_flags` +
    (orderCols.length ? ` ORDER BY ${orderCols.join(', ')}` : '')
  )).rows;
  const ov = (await db.query(
    `SELECT feature_key, target_type, target, effect FROM feature_flag_overrides
      WHERE (target_type = 'user' AND target = $1)
         OR (target_type = 'group' AND target = ANY($2))`,
    [String(userId), userGroups(ctx)]
  ).catch(() => ({ rows: [] }))).rows;
  const byKey = new Map();
  for (const o of ov.rows) {
    const list = byKey.get(o.feature_key) || [];
    list.push(o);
    byKey.set(o.feature_key, list);
  }
  const features = flags.map((f) => {
    const result = evaluate(ctx, f, byKey.get(f.feature_key) || []);
    return {
      key: f.feature_key,
      name: f.feature_name,
      description: f.description,
      category: f.category,
      state: f.state || 'live',
      minTier: f.min_tier,
      isPremium: f.is_premium === true,
      wikiKey: f.wiki_key,
      isAvailable: result.allowed,
      reason: result.reason,
    };
  });
  return { features, ctx };
};

module.exports = {
  STATES,
  GROUPS,
  STATE_META,
  TIER_HIERARCHY,
  userCtx,
  userGroups,
  evaluate,
  canAccess,
  featuresForUser,
};
