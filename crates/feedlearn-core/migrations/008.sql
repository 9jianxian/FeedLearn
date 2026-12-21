CREATE TABLE figure (
    card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    anchor INTEGER NOT NULL,
    src TEXT NOT NULL,
    alt TEXT NOT NULL,
    PRIMARY KEY(card_id,ordinal)
);
CREATE TABLE picture_copy (
    card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
    src TEXT NOT NULL,
    digest TEXT NOT NULL CHECK(length(digest)=64),
    PRIMARY KEY(card_id,src)
);
CREATE INDEX picture_files ON picture_copy(digest);
CREATE TABLE picture_mode (
    document_id INTEGER PRIMARY KEY REFERENCES document(id) ON DELETE CASCADE
);
PRAGMA user_version = 8;
