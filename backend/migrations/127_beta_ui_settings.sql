-- Migration 127: beta viewer UI settings — which tabs testers can see

CREATE TABLE IF NOT EXISTS beta_ui_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  hidden_tester_tabs TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO beta_ui_settings (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;
