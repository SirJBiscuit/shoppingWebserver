-- 140: Auto-discovered weekly-ad candidates awaiting admin review.
-- Discovery probes known-chain ad pages / store sites, scrapes item
-- candidates, and queues them here; an admin approves -> store_flyers
-- (which feeds /deals/weekly-ads + trainingHarvest) or rejects.
CREATE TABLE IF NOT EXISTS store_flyer_candidates (
  id            SERIAL PRIMARY KEY,
  store_id      INTEGER NOT NULL REFERENCES store_locations(id) ON DELETE CASCADE,
  flyer_url     TEXT,
  pdf_url       TEXT,
  week_start    DATE,
  week_end      DATE,
  items         JSONB,            -- [{name, price, category}] review payload
  item_count    INTEGER DEFAULT 0,
  source        VARCHAR(20),      -- 'jsonld' | 'text' | 'manual'
  discovered_url TEXT,            -- which probed URL yielded the items
  status        VARCHAR(20) NOT NULL DEFAULT 'pending',  -- pending|approved|rejected
  discovered_at TIMESTAMP DEFAULT NOW(),
  reviewed_at   TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_flyer_candidates_status ON store_flyer_candidates(status);
CREATE INDEX IF NOT EXISTS idx_flyer_candidates_store  ON store_flyer_candidates(store_id);
