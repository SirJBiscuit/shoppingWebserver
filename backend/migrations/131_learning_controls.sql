-- Migration 131: richer controls for learning DataStorage.

ALTER TABLE learning_settings
  ADD COLUMN IF NOT EXISTS retention_days INTEGER NOT NULL DEFAULT 90,
  ADD COLUMN IF NOT EXISTS collect_payloads BOOLEAN NOT NULL DEFAULT TRUE;
