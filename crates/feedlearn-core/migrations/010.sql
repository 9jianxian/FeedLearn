-- Only the latest schedule is needed. Manual mastery changes clear recall and cascade to this row.
CREATE TABLE review_plan (
 card_id INTEGER PRIMARY KEY REFERENCES recall(card_id) ON DELETE CASCADE,
 due INTEGER NOT NULL CHECK(due BETWEEN 0 AND 253402300799),
 streak INTEGER NOT NULL CHECK(streak BETWEEN 0 AND 4)
);
CREATE INDEX review_due ON review_plan(due);
CREATE TABLE review_day (
 card_id INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
 day TEXT NOT NULL CHECK(length(day)=10),
 forgot INTEGER NOT NULL CHECK(forgot>=0),
 familiar INTEGER NOT NULL CHECK(familiar>=0),
 learned INTEGER NOT NULL CHECK(learned>=0),
 PRIMARY KEY(day,card_id)
);
CREATE INDEX review_days ON review_day(card_id);
PRAGMA user_version=10;
