CREATE TABLE rss_source (
    document_id INTEGER PRIMARY KEY REFERENCES document(id),
    url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
    etag TEXT,
    modified TEXT,
    checked INTEGER,
    last_error TEXT
);
CREATE TABLE rss_item (
    card_id INTEGER PRIMARY KEY REFERENCES card(id),
    source_id INTEGER NOT NULL REFERENCES rss_source(document_id),
    identity TEXT NOT NULL,
    link TEXT,
    published INTEGER NOT NULL,
    UNIQUE(source_id,identity)
);
CREATE INDEX rss_recent ON rss_item(published DESC,card_id DESC);
PRAGMA user_version = 4;
