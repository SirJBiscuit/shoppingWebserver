-- Migration 146 — graduate layout variants to the real app.
-- A variant flagged `live` applies its element shifts to every signed-in
-- user on that page (LiveLayoutShifts fetches /api/zones/live). The partial
-- unique index enforces at most ONE live variant per page — activating a
-- variant also replaces the previous live one at the route level.
ALTER TABLE admin_layout_variants
  ADD COLUMN IF NOT EXISTS live BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS idx_layout_variants_one_live_per_page
  ON admin_layout_variants (page_path) WHERE live;
