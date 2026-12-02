-- Learning scale prep — daily rollups + scheduled harvest + unlock flags.
--
-- user_learning_daily: one row per (user, day, kind) so analytics can read
-- compact aggregates instead of scanning raw events forever. The nightly job
-- rolls events forward, then smart-purges: passive kinds (heartbeats, page
-- views) get raw-purged early since their value lives in aggregates, while
-- action kinds (clicks, searches, errors) keep the full retention window.
--
-- training_rules gains per-source harvest cadence so each pipeline can
-- self-scan on its own schedule, and learning_settings gains an `unlocks`
-- map recording which capabilities the admin has enabled / been notified
-- about.

CREATE TABLE IF NOT EXISTS user_learning_daily (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  kind VARCHAR(40) NOT NULL,
  events INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, kind)
);

CREATE INDEX IF NOT EXISTS idx_learning_daily_day ON user_learning_daily(day);
CREATE INDEX IF NOT EXISTS idx_learning_daily_kind ON user_learning_daily(kind, day);

ALTER TABLE training_rules
  ADD COLUMN IF NOT EXISTS harvest_cadence VARCHAR(10) NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS last_harvest_at TIMESTAMP;

ALTER TABLE learning_settings
  ADD COLUMN IF NOT EXISTS unlocks JSONB NOT NULL DEFAULT '{}'::jsonb;
