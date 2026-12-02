-- Migration 133: per-user weekly-ads preferences for the existing deals
-- system (store_locations / store_deals / store_flyers already exist).
-- Region + state decide which weekly ads apply; followed stores and
-- learning events (deal.view / deal.clip) drive personalized ranking.

CREATE TABLE IF NOT EXISTS user_deals_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  region TEXT,                    -- 'US-KY' style
  state TEXT,                     -- matches store_locations.state
  city TEXT,
  store_ids INTEGER[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
