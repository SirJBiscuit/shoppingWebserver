-- 143: Admin layout zones — bounding boxes the admin draws over app areas to
-- plan/annotate layout experiments. Admin-only overlay; invisible to users.
-- rect/shift are viewport FRACTIONS (0-1) so zones scale across screen sizes.
CREATE TABLE IF NOT EXISTS admin_layout_zones (
  id                SERIAL PRIMARY KEY,
  page_path         TEXT NOT NULL,                 -- '/dashboard' etc.
  name              TEXT NOT NULL,
  color             VARCHAR(20) NOT NULL DEFAULT 'cyan',
  notes             TEXT,
  rect              JSONB NOT NULL,                -- {x,y,w,h} fractions
  element_selectors JSONB NOT NULL DEFAULT '[]',   -- captured inside the zone
  shift             JSONB NOT NULL DEFAULT '{"dx":0,"dy":0}',  -- applied element offset (px)
  apply_layout      BOOLEAN NOT NULL DEFAULT FALSE,-- true = elements are translated
  sort              INTEGER NOT NULL DEFAULT 0,    -- z-order for overlapping zones
  created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMP DEFAULT NOW(),
  updated_at        TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_layout_zones_page ON admin_layout_zones(page_path);
