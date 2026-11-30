-- Migration 128: recipe -> shopping list send schema
-- These ALTERs/table only ever lived in src/database/migrations/ (which the
-- migration runner doesn't scan) — every recipe send 500'd on a fresh DB.

ALTER TABLE shopping_list_items
  ADD COLUMN IF NOT EXISTS recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL;
ALTER TABLE shopping_list_items
  ADD COLUMN IF NOT EXISTS original_recipe_quantity DECIMAL(10, 2);
ALTER TABLE shopping_list_items
  ADD COLUMN IF NOT EXISTS original_recipe_unit VARCHAR(50);
ALTER TABLE shopping_list_items
  ADD COLUMN IF NOT EXISTS is_converted BOOLEAN DEFAULT false;

CREATE TABLE IF NOT EXISTS shopping_list_recipes (
  id SERIAL PRIMARY KEY,
  shopping_list_id INTEGER REFERENCES shopping_lists(id) ON DELETE CASCADE,
  recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
  added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  is_completed BOOLEAN DEFAULT false
);

-- If the table pre-existed without the UNIQUE constraint, the unique index
-- gives ON CONFLICT (shopping_list_id, recipe_id) a target either way.
CREATE UNIQUE INDEX IF NOT EXISTS uq_shopping_list_recipes_pair
  ON shopping_list_recipes(shopping_list_id, recipe_id);
CREATE INDEX IF NOT EXISTS idx_shopping_list_items_recipe_id
  ON shopping_list_items(recipe_id);
