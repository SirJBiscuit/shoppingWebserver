-- 145: Repair pass for partially-failed migration 141.
-- 141's role backfill used users.is_beta_tester before it was column-guarded;
-- on DBs missing that column the file aborted and these tables never got
-- created (expectations/goals 500s). All statements idempotent — no-ops when
-- 141 applied cleanly.
ALTER TABLE user_learning_events
  ADD COLUMN IF NOT EXISTS actor_role VARCHAR(12) NOT NULL DEFAULT 'user';

CREATE INDEX IF NOT EXISTS idx_learning_events_role
  ON user_learning_events(actor_role, created_at);

CREATE TABLE IF NOT EXISTS admin_learning_goals (
  id          SERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  detail      TEXT,
  kind        VARCHAR(40),
  target      INTEGER DEFAULT 1,
  status      VARCHAR(12) NOT NULL DEFAULT 'active',
  seeded      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMP DEFAULT NOW(),
  resolved_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admin_expectations (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prompt      TEXT NOT NULL,
  context     JSONB DEFAULT '{}'::jsonb,
  answer      TEXT,
  status      VARCHAR(12) NOT NULL DEFAULT 'pending',
  asked_at    TIMESTAMP DEFAULT NOW(),
  answered_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_admin_expectations_status ON admin_expectations(status);
