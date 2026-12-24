-- Unknown dates on older cards stay unknown. Bulk actions share the same timestamp.
CREATE TABLE flag_dates (
  card_id INTEGER PRIMARY KEY REFERENCES card(id) ON DELETE CASCADE,
  favorite INTEGER NOT NULL CHECK(favorite >= 0),
  later INTEGER NOT NULL CHECK(later >= 0)
);
CREATE TRIGGER date_flags AFTER UPDATE OF favorite,later ON card_state
WHEN new.favorite <> old.favorite OR new.later <> old.later BEGIN
  INSERT INTO flag_dates VALUES(new.card_id,0,0) ON CONFLICT DO NOTHING;
  UPDATE flag_dates SET
    favorite=CASE WHEN old.favorite=new.favorite THEN favorite WHEN new.favorite=0 THEN 0 ELSE CAST(unixepoch('subsec')*1000 AS INTEGER) END,
    later=CASE WHEN old.later=new.later THEN later WHEN new.later=0 THEN 0 ELSE CAST(unixepoch('subsec')*1000 AS INTEGER) END
    WHERE card_id=new.card_id;
  DELETE FROM flag_dates WHERE card_id=new.card_id AND favorite=0 AND later=0;
END;
CREATE TABLE shelf_layout (
  slot INTEGER PRIMARY KEY CHECK(slot=1),
  layout TEXT NOT NULL CHECK(length(layout)<=2097152)
);
CREATE TABLE reading_anchor (
  slot INTEGER PRIMARY KEY CHECK(slot=1),
  card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
  fingerprint INTEGER NOT NULL,
  percent INTEGER NOT NULL CHECK(percent BETWEEN 0 AND 100),
  updated INTEGER NOT NULL
);
PRAGMA user_version=12;
