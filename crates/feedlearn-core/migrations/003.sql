ALTER TABLE card_state ADD COLUMN later INTEGER NOT NULL DEFAULT 0 CHECK(later IN (0,1));

-- External content keeps the authoritative text in card. Visibility is checked at query time.
CREATE VIRTUAL TABLE card_search USING fts5(
    title, trail, body, content='card', content_rowid='id', tokenize='trigram'
);
CREATE TRIGGER card_search_insert AFTER INSERT ON card BEGIN
    INSERT INTO card_search(rowid,title,trail,body) VALUES(new.id,new.title,new.trail,new.body);
END;
CREATE TRIGGER card_search_delete AFTER DELETE ON card BEGIN
    INSERT INTO card_search(card_search,rowid,title,trail,body)
        VALUES('delete',old.id,old.title,old.trail,old.body);
END;
CREATE TRIGGER card_search_update AFTER UPDATE OF title,trail,body ON card
WHEN old.title<>new.title OR old.trail<>new.trail OR old.body<>new.body BEGIN
    INSERT INTO card_search(card_search,rowid,title,trail,body)
        VALUES('delete',old.id,old.title,old.trail,old.body);
    INSERT INTO card_search(rowid,title,trail,body) VALUES(new.id,new.title,new.trail,new.body);
END;
INSERT INTO card_search(card_search) VALUES('rebuild');
PRAGMA user_version = 3;
