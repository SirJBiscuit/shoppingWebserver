-- Splurge-buy flag: marks a list item as an intentional treat/impulse buy.
-- Splurge rows render with a rose accent in the list and Looking-for-Next
-- card so users can see at a glance what's planned vs. indulgent.

ALTER TABLE shopping_list_items
  ADD COLUMN IF NOT EXISTS is_splurge BOOLEAN NOT NULL DEFAULT FALSE;
