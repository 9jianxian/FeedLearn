CREATE TABLE document (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sample INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE card (
  id INTEGER PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES document(id),
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  trail TEXT NOT NULL,
  body TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX active_position ON card(document_id,position) WHERE archived = 0;
CREATE TABLE card_state (
  card_id INTEGER PRIMARY KEY REFERENCES card(id),
  favorite INTEGER NOT NULL DEFAULT 0,
  mastered INTEGER NOT NULL DEFAULT 0,
  dismissed INTEGER NOT NULL DEFAULT 0,
  last_read INTEGER
);
CREATE TABLE resume (
  slot INTEGER PRIMARY KEY CHECK (slot = 1),
  card_id INTEGER NOT NULL REFERENCES card(id)
);
PRAGMA user_version = 1;
