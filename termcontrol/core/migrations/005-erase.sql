-- The owner may erase his own words. Only an entry named here first may lose its text, and nothing else about it may change.
CREATE TABLE erasures (entry TEXT PRIMARY KEY REFERENCES entries(id), event TEXT NOT NULL REFERENCES entries(id), at TEXT NOT NULL);
CREATE TRIGGER erasures_no_update BEFORE UPDATE ON erasures BEGIN SELECT RAISE(ABORT,'append-only record'); END;
CREATE TRIGGER erasures_no_delete BEFORE DELETE ON erasures BEGIN SELECT RAISE(ABORT,'append-only record'); END;
DROP TRIGGER entries_no_update;
CREATE TRIGGER entries_no_update BEFORE UPDATE ON entries
WHEN NOT (EXISTS (SELECT 1 FROM erasures WHERE entry=OLD.id) AND json_extract(NEW.payload,'$.erased')=1
 AND json_extract(OLD.payload,'$.erased') IS NULL
 AND NEW.ordinal=OLD.ordinal AND NEW.id=OLD.id AND NEW.conversation=OLD.conversation AND NEW.source=OLD.source AND NEW.run=OLD.run
 AND NEW.sender=OLD.sender AND NEW.recipient IS OLD.recipient AND NEW.kind=OLD.kind AND NEW.relates_to IS OLD.relates_to
 AND NEW.created=OLD.created AND NEW.sequence=OLD.sequence)
BEGIN SELECT RAISE(ABORT,'append-only record'); END;
