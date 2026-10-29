import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location('audit', Path(__file__).parents[1] / 'scripts/audit-request-lifecycle.py')


class AuditTest(unittest.TestCase):
    def test_missing_database_does_not_create_one_and_corrupt_ledger_fails(self):
        module = importlib.util.module_from_spec(SPEC)
        SPEC.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            ledger = root / 'ledger.jsonl'
            ledger.write_text('{}\n')
            database = root / 'absent.db'
            with self.assertRaises(sqlite3.OperationalError):
                module.audit(ledger, database, 'abc', ['R-1'])
            self.assertFalse(database.exists())
            ledger.write_text('{broken\n')
            with self.assertRaises(json.JSONDecodeError):
                module.audit(ledger, database, 'abc', ['R-1'])

    def test_complete_counts_read_only_and_no_completion_inference(self):
        module = importlib.util.module_from_spec(SPEC)
        SPEC.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            ledger = root / 'ledger.jsonl'
            ledger.write_text('\n'.join(json.dumps(row) for row in [
                {'e': 'capture', 'id': 'R-1', 'source': 'bot:abc', 'msgId': 'original', 'words': 'private text', 'at': 1},
                {'e': 'assign', 'id': 'R-1', 'pane': 'worker', 'delivery': 'D-1:queued', 'at': 2},
                {'e': 'status', 'id': 'R-1', 'status': 'partial', 'at': 3},
                {'e': 'capture', 'id': 'R-2', 'source': 'bot:other', 'words': 'other private text', 'at': 4},
            ]))
            db = root / 'events.db'
            connection = sqlite3.connect(db)
            connection.executescript('CREATE TABLE action_evidence(id INTEGER PRIMARY KEY, bot_id TEXT, kind TEXT, state TEXT, action_id TEXT, result_code TEXT, created_at TEXT); CREATE TABLE action_evidence_requests(evidence_id INTEGER,request_id TEXT);')
            for number in range(150):
                connection.execute('INSERT INTO action_evidence VALUES(?,?,?,?,?,?,?)', (number, 'abc', 'tool', 'succeeded', 'tool', 'tool_returned_success', '2026-10-29'))
                connection.execute('INSERT INTO action_evidence_requests VALUES(?,?)', (number, 'R-1'))
            connection.commit()
            connection.close()
            before = (ledger.read_bytes(), db.read_bytes())
            result = module.audit(ledger, db, 'abc', ['R-1', 'R-2'])
            self.assertEqual(result['requests'][0]['action_count'], 150)
            self.assertEqual(result['requests'][0]['stages']['product_verified'], 'unproven')
            self.assertEqual(result['requests'][0]['status'], 'partial')
            self.assertEqual(result['requests'][0]['history'][1]['delivery'], 'D-1:queued')
            self.assertEqual(result['requests'][1]['error'], 'outside_bot_scope')
            self.assertEqual(before, (ledger.read_bytes(), db.read_bytes()))
            self.assertNotIn('private text', json.dumps(result))


if __name__ == '__main__':
    unittest.main()
