CREATE TABLE pdf_rules (
  document_id INTEGER PRIMARY KEY REFERENCES document(id) ON DELETE CASCADE,
  pages TEXT NOT NULL,
  length INTEGER NOT NULL CHECK(length BETWEEN 300 AND 4000),
  sentences INTEGER NOT NULL CHECK(sentences IN (0,1))
);
CREATE TABLE reading_settings (
  slot INTEGER PRIMARY KEY CHECK(slot=1),
  articles INTEGER NOT NULL CHECK(articles BETWEEN 1 AND 9)
);
INSERT INTO reading_settings VALUES(1,3);
PRAGMA user_version = 7;
