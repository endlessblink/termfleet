CREATE TABLE scheduled_items (
 conversation TEXT NOT NULL REFERENCES conversations(id), routine TEXT NOT NULL,
 scheduled TEXT NOT NULL, entry TEXT NOT NULL UNIQUE REFERENCES entries(id),
 PRIMARY KEY(conversation,routine,scheduled)
);
CREATE TABLE approval_uses (approval TEXT PRIMARY KEY REFERENCES approvals(id), event TEXT NOT NULL UNIQUE REFERENCES entries(id));
