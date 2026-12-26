-- Most recent confirmed note import. Never infer edits from last_read or a filename.
CREATE TABLE import_change (
 card_id INTEGER PRIMARY KEY REFERENCES card(id) ON DELETE CASCADE,
 added INTEGER NOT NULL CHECK(added IN (0,1))
);
PRAGMA user_version=14;
