CREATE TABLE conversations (id TEXT PRIMARY KEY, created TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, stopped INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sources (id TEXT PRIMARY KEY, conversation TEXT NOT NULL REFERENCES conversations(id), run TEXT NOT NULL, sender TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','bot','agent','importer')), token TEXT NOT NULL UNIQUE, sequence INTEGER NOT NULL DEFAULT 0);
CREATE TABLE entries (
 ordinal INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
 conversation TEXT NOT NULL REFERENCES conversations(id), source TEXT NOT NULL REFERENCES sources(id),
 run TEXT NOT NULL, sender TEXT NOT NULL, recipient TEXT, kind TEXT NOT NULL,
 relates_to TEXT REFERENCES entries(id), created TEXT NOT NULL, sequence INTEGER NOT NULL,
 payload TEXT NOT NULL, UNIQUE(source, sequence)
);
CREATE TRIGGER entries_no_update BEFORE UPDATE ON entries BEGIN SELECT RAISE(ABORT,'append-only record'); END;
CREATE TRIGGER entries_no_delete BEFORE DELETE ON entries BEGIN SELECT RAISE(ABORT,'append-only record'); END;
CREATE TABLE states (entry TEXT PRIMARY KEY REFERENCES entries(id), state TEXT NOT NULL, reason TEXT NOT NULL, revision INTEGER NOT NULL, changed TEXT NOT NULL);
CREATE TABLE attempts (id TEXT PRIMARY KEY, entry TEXT NOT NULL REFERENCES entries(id), event TEXT NOT NULL UNIQUE REFERENCES entries(id), result TEXT NOT NULL);
CREATE TABLE attachments (id TEXT PRIMARY KEY REFERENCES entries(id), message TEXT NOT NULL REFERENCES entries(id), digest TEXT NOT NULL, location TEXT NOT NULL);
CREATE TABLE attachment_receipts (attachment TEXT NOT NULL REFERENCES attachments(id), recipient TEXT NOT NULL, event TEXT NOT NULL UNIQUE REFERENCES entries(id), PRIMARY KEY(attachment,recipient));
CREATE TABLE approvals (id TEXT PRIMARY KEY REFERENCES entries(id), target TEXT NOT NULL REFERENCES entries(id), version TEXT NOT NULL, UNIQUE(target,version));
CREATE TABLE policies (name TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL, who TEXT NOT NULL, created TEXT NOT NULL, event TEXT NOT NULL REFERENCES entries(id), PRIMARY KEY(name,version));
CREATE TABLE inbox (id TEXT PRIMARY KEY, source TEXT NOT NULL, sequence INTEGER NOT NULL, envelope TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','accepted','rejected')), error TEXT, UNIQUE(source,sequence));
CREATE INDEX entries_conversation ON entries(conversation,ordinal);
CREATE INDEX inbox_pending ON inbox(source,status,sequence);
