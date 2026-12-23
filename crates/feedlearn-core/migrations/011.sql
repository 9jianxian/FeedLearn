-- Existing documents have no reliable timestamp. Only record new arrivals.
CREATE TABLE document_arrival (
  document_id INTEGER PRIMARY KEY REFERENCES document(id) ON DELETE CASCADE,
  arrived INTEGER NOT NULL CHECK(arrived BETWEEN 0 AND 253402300799)
);
CREATE TRIGGER record_arrival AFTER INSERT ON document BEGIN
  INSERT INTO document_arrival VALUES(new.id, unixepoch());
END;
PRAGMA user_version=11;
