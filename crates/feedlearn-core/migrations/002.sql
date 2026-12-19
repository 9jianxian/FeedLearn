CREATE TABLE folder_root (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL UNIQUE
);
CREATE TABLE folder_source (
    document_id INTEGER PRIMARY KEY REFERENCES document(id),
    root_id INTEGER NOT NULL REFERENCES folder_root(id),
    relative TEXT NOT NULL,
    digest BLOB NOT NULL CHECK(length(digest)=32),
    UNIQUE(root_id, relative)
);
PRAGMA user_version = 2;
