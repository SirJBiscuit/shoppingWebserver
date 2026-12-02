const db = require('../database/db');
const { canAccess, featuresForUser, TIER_HIERARCHY } = require('../services/featureFlags');

// Tier hierarchy: guest < free < premium (re-exported for existing callers)
// TIER_HIERARCHY now lives in services/featureFlags.js

/**
 * Check if user has access to a feature — delegates to the unified
 * evaluator (state lifecycle + overrides + tiers).
 */
const hasFeatureAccess = async (userId, featureKey) => {
  try {
    return await canAccess(userId, featureKey);
  } catch (error) {
    console.error('Error checking feature access:', error);
    return false;
  }
};

/**
 * Get all features accessible to a user — evaluated rows only
 * (keeps the historical return shape used by /features/flags).
 */
const getUserFeatures = async (userId) => {
  try {
    const { features } = await featuresForUser(userId);
    return features.filter((f) => f.isAvailable);
  } catch (error) {
    console.error('Error getting user features:', error);
    return [];
  }
};

/**
 * Get tier limits for a user
 */
const getUserLimits = async (userId) => {
  try {
    const userResult = await db.query(
      'SELECT subscription_tier, is_guest FROM users WHERE id = $1',
      [userId]
    );

    if (userResult.rows.length === 0) {
      return {};
    }

    const user = userResult.rows[0];
    const userTier = user.is_guest ? 'guest' : (user.subscription_tier || 'free');

    const limitsResult = await db.query(
      'SELECT limit_key, limit_value FROM tier_limits WHERE tier_name = $1',
      [userTier]
    );

    const limits = {};
    limitsResult.rows.forEach(row => {
      limits[row.limit_key] = row.limit_value;
    });

    return limits;
  } catch (error) {
    console.error('Error getting user limits:', error);
    return {};
  }
};

/**
 * Middleware to check feature access — server-side enforcement.
 * Usage: router.get('/x', auth, requireFeature('store_deals'), handler)
 * Returns 403 { error: 'feature_unavailable', feature } when denied.
 */
const requireFeature = (featureKey) => {
  return async (req, res, next) => {
    if (!req.user?.id) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const hasAccess = await hasFeatureAccess(req.user.id, featureKey);

    if (!hasAccess) {
      return res.status(403).json({
        error: 'feature_unavailable',
        feature: featureKey,
        message: 'This feature is not available on your current plan'
      });
    }

    next();
  };
};

module.exports = {
  hasFeatureAccess,
  getUserFeatures,
  getUserLimits,
  requireFeature,
  TIER_HIERARCHY
};
