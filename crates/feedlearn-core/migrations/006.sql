CREATE TABLE refresh_settings (
    slot INTEGER PRIMARY KEY CHECK(slot=1),
    minutes INTEGER NOT NULL CHECK(minutes IN (0,15,30,60,180))
);
INSERT INTO refresh_settings VALUES(1,0);
-- Distinguish an old request from a newly added subscription reusing the same id and URL.
ALTER TABLE rss_source ADD COLUMN generation BLOB NOT NULL DEFAULT X'';
PRAGMA user_version = 6;
