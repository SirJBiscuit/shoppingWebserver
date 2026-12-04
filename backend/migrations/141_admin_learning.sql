-- 141: Admin/beta-separated usage learning (adminMDL).
--
-- actor_role stamps each event with the author's audience at write time so
-- analytics can split "what admins do" from "what beta testers do" without
-- joining users per query (role changes mid-history don't rewrite the past).
ALTER TABLE user_learning_events
  ADD COLUMN IF NOT EXISTS actor_role VARCHAR(12) NOT NULL DEFAULT 'user';

CREATE INDEX IF NOT EXISTS idx_learning_events_role
  ON user_learning_events(actor_role, created_at);

-- Backfill existing rows from the users table (best-effort; users deleted
-- later keep their recorded role). Column-guarded: partially-migrated prod
-- may not have is_beta_tester yet — a failed statement would abort this file
-- and the tables below would never be created.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'is_beta_tester') THEN
    UPDATE user_learning_events e SET actor_role = CASE
      WHEN u.is_admin THEN 'admin'
      WHEN u.is_beta_tester THEN 'beta'
      ELSE 'user' END
    FROM users u WHERE u.id = e.user_id;
  ELSIF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'is_admin') THEN
    UPDATE user_learning_events e SET actor_role = CASE
      WHEN u.is_admin THEN 'admin' ELSE 'user' END
    FROM users u WHERE u.id = e.user_id;
  END IF;
END $$;

-- Admin goals/tasks — the system tracks what the admin is doing (events)
-- vs what they said they'd do. Auto-seeded goals measure progress from
-- events; admin can add custom ones or complete/dismiss them.
CREATE TABLE IF NOT EXISTS admin_learning_goals (
  id          SERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  detail      TEXT,
  kind        VARCHAR(40),            -- learning kind that advances it (NULL = manual)
  target      INTEGER DEFAULT 1,      -- events needed when kind is set
  status      VARCHAR(12) NOT NULL DEFAULT 'active',  -- active|done|dismissed
  seeded      BOOLEAN NOT NULL DEFAULT FALSE,         -- system-created vs admin-created
  created_at  TIMESTAMP DEFAULT NOW(),
  resolved_at TIMESTAMP
);

-- Expectation capture — when the admin behaves like something should have
-- happened (dead-clicks, rapid repeats), we ask "what did you expect?" and
-- keep the Q&A so patterns can drive optimization suggestions.
CREATE TABLE IF NOT EXISTS admin_expectations (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prompt      TEXT NOT NULL,
  context     JSONB DEFAULT '{}'::jsonb,   -- element/kind/data that triggered it
  answer      TEXT,
  status      VARCHAR(12) NOT NULL DEFAULT 'pending',  -- pending|answered|dismissed
  asked_at    TIMESTAMP DEFAULT NOW(),
  answered_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_admin_expectations_status ON admin_expectations(status);
