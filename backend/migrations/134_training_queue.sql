-- Unified training-data queue — every source that wants to teach the app
-- (deals terms, weekly-ad terms, MDL suggestions, price candidates, future
-- pipelines) enqueues candidates here instead of writing directly into
-- trained tables. Nothing reaches MDL/deals/learning without passing through
-- the same validated apply path, so untrusted data can never corrupt trained
-- data. Admins review in one place; per-source rules allow safe offload via
-- confidence-gated auto-approve once volume grows.

CREATE TABLE IF NOT EXISTS training_queue (
  id SERIAL PRIMARY KEY,
  source VARCHAR(30) NOT NULL,            -- 'deals' | 'weekly_ad' | 'mdl' | 'price' | ...
  item_type VARCHAR(30) NOT NULL,         -- 'mdl_term' | ...
  payload JSONB NOT NULL,                 -- { kind, term, context }
  dedupe_key VARCHAR(200) NOT NULL,       -- normalized identity within a source
  confidence NUMERIC(4,3) NOT NULL DEFAULT 0.5,
  priority INT NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',  -- 'pending' | 'approved' | 'rejected'
  auto_approved BOOLEAN NOT NULL DEFAULT FALSE,
  suggested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (source, dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_training_queue_status
  ON training_queue(status, source, priority DESC, created_at);

-- Per-source review rules — bounds on how much each pipeline can hold and
-- whether high-confidence items may auto-approve through the same validator.
CREATE TABLE IF NOT EXISTS training_rules (
  source VARCHAR(30) PRIMARY KEY,
  auto_approve BOOLEAN NOT NULL DEFAULT FALSE,
  min_confidence NUMERIC(4,3) NOT NULL DEFAULT 0.9,
  max_pending INT NOT NULL DEFAULT 500,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO training_rules (source) VALUES
  ('deals'), ('weekly_ad'), ('mdl'), ('price'), ('learning')
ON CONFLICT (source) DO NOTHING;
