-- Invented students must never be contacted for real, even when a real provider is connected.
ALTER TABLE leads ADD COLUMN synthetic INTEGER NOT NULL DEFAULT 0;
UPDATE leads SET synthetic=1 WHERE consent_by='Student, synthetic data';

ALTER TABLE chats ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0;

-- Live browser calls. The offer and answer only help the two browsers find each other. Both are wiped when the call ends.
CREATE TABLE calls (
  id TEXT PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES leads(id), chat_id TEXT NOT NULL, user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('voice','video')),
  status TEXT NOT NULL CHECK (status IN ('ringing','active','ended','declined','missed')),
  offer TEXT, answer TEXT, created_at INTEGER NOT NULL, answered_at INTEGER
);
CREATE INDEX calls_chat ON calls(chat_id, created_at);
