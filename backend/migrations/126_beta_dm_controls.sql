-- Migration 126: beta DM controls
-- Per-tester DM gate + a single-row settings table so the admin can
-- kill tester→admin DMs globally or cap them per day.

ALTER TABLE beta_testers
  ADD COLUMN IF NOT EXISTS can_dm BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS beta_dm_settings (
  id                 BOOLEAN PRIMARY KEY DEFAULT TRUE,
  dm_enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  tester_daily_limit INTEGER NOT NULL DEFAULT 0,  -- 0 = unlimited
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT singleton CHECK (id)
);

INSERT INTO beta_dm_settings (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;
