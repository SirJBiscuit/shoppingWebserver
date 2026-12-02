-- Migration 129: user learning DataStorage — append-only behavioral event store.
-- Events are recorded client-side (activity heartbeats, feature opens, custom
-- kinds) and aggregated by the learning service into per-user patterns.

CREATE TABLE IF NOT EXISTS user_learning_events (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(40) NOT NULL,
  data JSONB NOT NULL DEFAULT '{}',
  client_tz VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ule_user_kind_time ON user_learning_events (user_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS ule_user_time ON user_learning_events (user_id, created_at DESC);
