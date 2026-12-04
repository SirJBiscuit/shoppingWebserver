-- 142: Admin element controls — temporarily disable any UI element for all
-- users until the admin re-enables it (inspector disabler tool).
--
-- Elements are identified by a generated CSS selector (selectorFor). Selectors
-- are best-effort anchors — if the DOM changes and a selector stops matching,
-- the row stays active but simply affects nothing; the admin re-enables it
-- from the inspector drawer's disabled list.
CREATE TABLE IF NOT EXISTS admin_disabled_elements (
  id          SERIAL PRIMARY KEY,
  selector    TEXT NOT NULL,             -- css selector the guard applies
  label       TEXT,                      -- human description ("button 'Add item'")
  reason      TEXT,                      -- optional admin note shown to users
  disabled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  active      BOOLEAN NOT NULL DEFAULT TRUE,  -- false = re-enabled (kept as history)
  created_at  TIMESTAMP DEFAULT NOW(),
  enabled_at  TIMESTAMP                  -- when it was re-enabled
);

-- One active row per selector — re-disabling an already-disabled element is a no-op.
CREATE UNIQUE INDEX IF NOT EXISTS uq_disabled_elements_selector_active
  ON admin_disabled_elements(selector) WHERE active;

CREATE INDEX IF NOT EXISTS idx_disabled_elements_active ON admin_disabled_elements(active);
