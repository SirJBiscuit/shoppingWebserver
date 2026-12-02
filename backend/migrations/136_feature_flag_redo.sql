-- Migration 136: Feature flag system redo
-- Unifies the flag model into a single lifecycle `state` + audience gates +
-- per-user/group overrides + premium config, and links flags to Feature Wiki
-- entries via wiki_key.

ALTER TABLE feature_flags
  ADD COLUMN IF NOT EXISTS state VARCHAR(20),
  ADD COLUMN IF NOT EXISTS wiki_key VARCHAR(100),
  ADD COLUMN IF NOT EXISTS is_premium BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS premium_config JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS notes TEXT;

-- Backfill unified state from the legacy boolean/column model.
-- disabled       — off for everyone, period
-- admin_testing  — enabled but admins-only preview
-- beta           — admins + beta testers
-- live           — everyone who meets min_tier
-- premium        — live but premium-tier gated (is_premium + min_tier)
-- deprecated     — hidden from everyone except admins (sunsetting)
UPDATE feature_flags SET state = CASE
  WHEN is_enabled = false THEN 'disabled'
  WHEN is_limbo = true THEN 'deprecated'
  WHEN admin_only = true THEN 'admin_testing'
  ELSE 'live'   -- beta_default is a per-tester gate, not a visibility state
END
WHERE state IS NULL;

-- Promote legacy premium signals: requires_premium rows become premium state.
UPDATE feature_flags
   SET state = 'premium', is_premium = true, min_tier = 'premium'
 WHERE requires_premium = true AND state = 'live';

-- Unified per-user / per-group override layer. Deny beats allow, overrides
-- beat the state/tier gates (except 'disabled' which is a hard kill).
CREATE TABLE IF NOT EXISTS feature_flag_overrides (
  id SERIAL PRIMARY KEY,
  feature_key VARCHAR(100) NOT NULL REFERENCES feature_flags(feature_key) ON DELETE CASCADE,
  target_type VARCHAR(10) NOT NULL CHECK (target_type IN ('user','group')),
  target VARCHAR(150) NOT NULL,          -- user id (text) or group: admins|beta_testers|premium_users|free_users|guests
  effect VARCHAR(10) NOT NULL CHECK (effect IN ('allow','deny')),
  reason TEXT,
  created_by INTEGER,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (feature_key, target_type, target)
);
CREATE INDEX IF NOT EXISTS idx_ffo_key ON feature_flag_overrides(feature_key);
CREATE INDEX IF NOT EXISTS idx_ffo_target ON feature_flag_overrides(target_type, target);

-- Migrate existing per-tester overrides into the unified table (skip keys
-- that don't exist in feature_flags so the FK stays intact).
INSERT INTO feature_flag_overrides (feature_key, target_type, target, effect)
SELECT o.feature_key, 'user', o.user_id::text, CASE WHEN o.allowed THEN 'allow' ELSE 'deny' END
  FROM beta_tester_feature_overrides o
 WHERE o.feature_key IS NOT NULL
   AND EXISTS (SELECT 1 FROM feature_flags f WHERE f.feature_key = o.feature_key)
ON CONFLICT (feature_key, target_type, target) DO NOTHING;
