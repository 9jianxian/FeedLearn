-- One bounded zlib stream per imported text document. No device paths.
CREATE TABLE document_snapshot (
  document_id INTEGER PRIMARY KEY REFERENCES document(id) ON DELETE CASCADE,
  content BLOB NOT NULL CHECK(length(content) BETWEEN 1 AND 5308416)
);
PRAGMA user_version=16;
