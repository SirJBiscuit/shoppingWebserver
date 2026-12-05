-- 147: flyer -> MDL teaching provenance
-- teachFlyerItems writes what it taught (product id, normalized name,
-- category, whether it created the product) + stamps price-history rows
-- with the flyer id, so deleting a flyer can unteach exactly what it
-- taught. Also powers junk cleanup for items already learned.

ALTER TABLE mdl_price_history
  ADD COLUMN IF NOT EXISTS flyer_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_mdl_price_history_flyer
  ON mdl_price_history(flyer_id) WHERE flyer_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS store_flyer_taught (
  id SERIAL PRIMARY KEY,
  flyer_id INTEGER NOT NULL,
  product_id INTEGER REFERENCES product_master_data(id) ON DELETE CASCADE,
  normalized_name TEXT NOT NULL,
  category TEXT,
  created_new BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sft_flyer ON store_flyer_taught(flyer_id);
