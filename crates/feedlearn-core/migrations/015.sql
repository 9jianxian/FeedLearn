-- Keep document-wide definitions separate from individual reading cards.
CREATE TABLE note_context (
  document_id INTEGER PRIMARY KEY REFERENCES document(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  modified INTEGER,
  updated INTEGER NOT NULL
);
CREATE TABLE passage_check (
  id INTEGER PRIMARY KEY,
  card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
  block TEXT NOT NULL,
  offset INTEGER NOT NULL CHECK(offset >= 0),
  quote TEXT NOT NULL,
  revision INTEGER NOT NULL,
  UNIQUE(card_id, block, offset, quote)
);
PRAGMA user_version=15;
