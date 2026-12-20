-- Keep the summary on card. The full inline article is fetched only for detail.
ALTER TABLE rss_item ADD COLUMN content TEXT;
-- No row means automatic parsing. Changing one source never resets another.
CREATE TABLE rss_rules (
    source_id INTEGER PRIMARY KEY REFERENCES rss_source(document_id),
    title_field TEXT NOT NULL,
    summary_field TEXT NOT NULL,
    content_field TEXT NOT NULL,
    excerpt_length INTEGER NOT NULL CHECK(excerpt_length BETWEEN 1 AND 800)
);
-- The old parser discarded content. Revalidate unconditionally on the next manual refresh.
UPDATE rss_source SET etag=NULL, modified=NULL;
PRAGMA user_version = 5;
