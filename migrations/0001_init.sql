CREATE TABLE teams (id TEXT PRIMARY KEY, name TEXT NOT NULL);

CREATE TABLE users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('counsellor','lead','manager')),
  team_id TEXT REFERENCES teams(id), courses TEXT NOT NULL DEFAULT '',
  pw_salt TEXT NOT NULL, pw_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
);

-- Only the public half of a device key is stored. The private half cannot be exported from the browser.
CREATE TABLE devices (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, public_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','revoked')),
  user_id TEXT REFERENCES users(id), reviewer_until INTEGER,
  created_at INTEGER NOT NULL, approved_by TEXT
);

CREATE TABLE networks (id TEXT PRIMARY KEY, label TEXT NOT NULL, cidr TEXT NOT NULL);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT, expires_at INTEGER NOT NULL
);

CREATE TABLE leads (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  phone_enc TEXT, phone_hash TEXT UNIQUE, phone_mask TEXT,
  email_enc TEXT, email_hash TEXT, email_mask TEXT,
  course TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', source TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new','contacted','counselled','applied','admitted','lost')),
  owner_id TEXT REFERENCES users(id), team_id TEXT REFERENCES teams(id),
  next_action TEXT, next_action_at INTEGER,
  waiting_since INTEGER,
  consent_at INTEGER, consent_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX leads_owner ON leads(owner_id, stage);
CREATE INDEX leads_team ON leads(team_id, stage);
CREATE INDEX leads_email ON leads(email_hash);

-- One table for every channel: this is the student timeline.
CREATE TABLE events (
  id TEXT PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES leads(id),
  channel TEXT NOT NULL CHECK (channel IN ('call','whatsapp','sms','email','webchat','video','walkin','note','system')),
  direction TEXT NOT NULL CHECK (direction IN ('in','out','internal')),
  body_enc TEXT NOT NULL, meta TEXT NOT NULL DEFAULT '{}',
  external_id TEXT UNIQUE, chat_id TEXT, user_id TEXT,
  simulated INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX events_lead ON events(lead_id, created_at);
CREATE INDEX events_chat ON events(chat_id, created_at);

CREATE TABLE chats (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, lead_id TEXT NOT NULL, created_at INTEGER NOT NULL);

CREATE TABLE nonces (nonce TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE hits (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX hits_key ON hits(key, at);

CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL,
  user_id TEXT, device_id TEXT, ip TEXT, action TEXT NOT NULL,
  lead_id TEXT, outcome TEXT NOT NULL CHECK (outcome IN ('ok','blocked')), detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX audit_user ON audit(user_id, action, at);

-- The log is append-only: the database itself refuses edits and deletes.
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
