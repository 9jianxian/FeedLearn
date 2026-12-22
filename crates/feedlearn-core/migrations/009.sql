CREATE TABLE study_label (
 id INTEGER PRIMARY KEY CHECK(id>0),
 kind TEXT NOT NULL CHECK(kind IN ('tag','folder')),
 name TEXT NOT NULL COLLATE NOCASE CHECK(length(trim(name)) BETWEEN 1 AND 128),
 color INTEGER NOT NULL CHECK(color BETWEEN 0 AND 5),
 UNIQUE(kind,name)
);
CREATE TABLE study_member (
 card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
 label_id INTEGER NOT NULL REFERENCES study_label(id) ON DELETE CASCADE,
 PRIMARY KEY(card_id,label_id)
);
CREATE INDEX study_members ON study_member(label_id,card_id);
CREATE TABLE annotation (
 id INTEGER PRIMARY KEY CHECK(id>0),
 card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
 quote TEXT NOT NULL CHECK(length(quote) <= 4096),
 memo TEXT NOT NULL CHECK(length(memo) <= 4096),
 anchor TEXT NOT NULL CHECK(length(anchor) <= 512),
 start INTEGER NOT NULL CHECK(start BETWEEN 0 AND 100000000),
 CHECK(length(trim(quote))+length(trim(memo))>0)
);
CREATE INDEX annotations ON annotation(card_id);
CREATE TABLE recall (
 card_id INTEGER PRIMARY KEY REFERENCES card(id) ON DELETE CASCADE,
 rating INTEGER NOT NULL CHECK(rating BETWEEN 0 AND 2)
);
CREATE TABLE study_day (
 card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
 day TEXT NOT NULL CHECK(length(day)=10),
 opens INTEGER NOT NULL CHECK(opens >= 0),
 seconds INTEGER NOT NULL CHECK(seconds >= 0),
 PRIMARY KEY(day,card_id)
);
CREATE INDEX study_days ON study_day(card_id);
CREATE TRIGGER unfile AFTER UPDATE OF favorite ON card_state WHEN NEW.favorite=0
BEGIN
 DELETE FROM study_member WHERE card_id=NEW.card_id AND label_id IN (SELECT id FROM study_label WHERE kind='folder');
END;
CREATE TRIGGER clear_rating AFTER UPDATE OF mastered ON card_state
BEGIN
 DELETE FROM recall WHERE card_id=NEW.card_id;
END;
PRAGMA user_version=9;
