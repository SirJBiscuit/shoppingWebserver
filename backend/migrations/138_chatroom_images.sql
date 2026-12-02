-- Chatroom image attachments: testers/admins can drop a screenshot on a
-- message (uploaded via /api/images/upload, URL stored here).

ALTER TABLE beta_chatroom_messages
  ADD COLUMN IF NOT EXISTS image_url TEXT;
