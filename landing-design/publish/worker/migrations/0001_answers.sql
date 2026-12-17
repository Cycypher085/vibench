CREATE TABLE answers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 form_version INTEGER NOT NULL,
 email TEXT NOT NULL,
 answers TEXT NOT NULL CHECK(json_valid(answers)),
 suspect INTEGER NOT NULL CHECK(suspect IN (0,1)),
 invited_at TEXT
);
CREATE INDEX answers_email ON answers(email COLLATE NOCASE,id);
