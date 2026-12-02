-- Migration 130: admin controls for the user learning DataStorage system.
-- Lets the admin turn collection off globally or disable selected event kinds.

CREATE TABLE IF NOT EXISTS learning_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  disabled_kinds TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO learning_settings (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;
