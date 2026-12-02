-- Migration 137: ntfy_user_settings deep repair
-- Bug #7 follow-up: user-side pushes silently broken while admin/beta
-- alerts work. Likely prod causes on a partially-migrated DB:
--   * ntfy_user_settings missing the user_id column or unique constraint
--     → INSERT ... ON CONFLICT (user_id) throws 42P10 → every settings
--     save 500s → no user rows exist → notifyUsers has nobody to send to
--   * types column not jsonb → the notifyUsers ->> filter throws 42883
-- All statements are idempotent and defensive.

-- Ensure the table + key column exist (101 covers the rest).
CREATE TABLE IF NOT EXISTS ntfy_user_settings (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    topic VARCHAR(200) DEFAULT '',
    enabled BOOLEAN DEFAULT FALSE,
    types JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_expiry_alert_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE ntfy_user_settings ADD COLUMN IF NOT EXISTS user_id INTEGER;

-- Drop duplicate user rows so the unique index can build.
DELETE FROM ntfy_user_settings a
      USING ntfy_user_settings b
      WHERE a.user_id = b.user_id AND a.ctid < b.ctid;

-- Unique index satisfies ON CONFLICT (user_id) even when the original
-- PRIMARY KEY was never created.
CREATE UNIQUE INDEX IF NOT EXISTS ntfy_user_settings_user_key
    ON ntfy_user_settings(user_id);

-- types must be jsonb for the ->> opt-out filter; retype if a partial
-- migration left it as text/varchar (castable '{}' values only).
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_name = 'ntfy_user_settings'
           AND column_name = 'types'
           AND data_type NOT IN ('jsonb','json')
    ) THEN
        ALTER TABLE ntfy_user_settings
            ALTER COLUMN types TYPE jsonb
            USING COALESCE(types::jsonb, '{}'::jsonb);
        ALTER TABLE ntfy_user_settings
            ALTER COLUMN types SET DEFAULT '{}'::jsonb;
    END IF;
EXCEPTION WHEN OTHERS THEN
    -- Uncastable data — reset to default rather than block the deploy.
    UPDATE ntfy_user_settings SET types = '{}'::jsonb WHERE TRUE;
END $$;

UPDATE ntfy_user_settings SET types = '{}'::jsonb WHERE types IS NULL;
ALTER TABLE ntfy_user_settings ALTER COLUMN types SET NOT NULL;
