-- 144: Admin layout variants — page-level snapshots of element shifts the
-- admin assembles from zone work. Variants are compared/previewed live and
-- the learning layer scores them (preview count, favorited) to recommend one.
CREATE TABLE IF NOT EXISTS admin_layout_variants (
  id               SERIAL PRIMARY KEY,
  page_path        TEXT NOT NULL,
  name             TEXT NOT NULL,
  snapshot         JSONB NOT NULL DEFAULT '[]',   -- [{selector, dx, dy}] full-page shift map
  zone_ids         JSONB NOT NULL DEFAULT '[]',   -- zones that contributed
  favorite         BOOLEAN NOT NULL DEFAULT FALSE,
  preview_count    INTEGER NOT NULL DEFAULT 0,    -- how often the admin previewed it
  preview_seconds  INTEGER NOT NULL DEFAULT 0,    -- cumulative seconds left active
  last_previewed_at TIMESTAMP,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_layout_variants_page ON admin_layout_variants(page_path);
