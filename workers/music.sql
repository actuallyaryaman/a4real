CREATE TABLE IF NOT EXISTS music_state (
  slot TEXT PRIMARY KEY CHECK (slot IN ('playing','recent')),
  stamp INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  album TEXT NOT NULL
);
