-- Archive counts and page keys never need to read the active notes.
CREATE INDEX archived_by_document ON card(document_id DESC, id DESC) WHERE archived=1;
-- Updates, source details and deletions also need both versions of a note.
CREATE INDEX document_history ON card(document_id, archived, position);
PRAGMA user_version=17;
