#!/usr/bin/env python3
"""Read-only, explicitly scoped lifecycle evidence; never a completion authority."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sqlite3
from datetime import datetime, timezone


def audit(ledger, database, bot_id, request_ids):
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,100}', bot_id):
        raise ValueError('Invalid bot identifier')
    if not request_ids or any(not re.fullmatch(r'R-\d+', item) for item in request_ids):
        raise ValueError('Explicit request identifiers are required')
    requested = set(request_ids)
    raw = Path(ledger).read_bytes()
    histories = {item: [] for item in requested}
    captures = {}
    scope = {}
    for number, line in enumerate(raw.splitlines(), 1):
        if not line.strip():
            continue
        event = json.loads(line)  # Corrupt evidence fails visibly; never skip it silently.
        item = event.get('id')
        if event.get('e') == 'capture' and event.get('source') == 'bot:' + bot_id:
            scope[item] = 'new'
        elif item in scope:
            if event.get('e') == 'status':
                scope[item] = event['status']
            elif event.get('e') == 'assign' and scope[item] not in ('ready', 'done', 'dropped'):
                scope[item] = 'assigned'
        if item not in requested:
            continue
        if event.get('e') == 'capture':
            captures[item] = event
        histories[item].append({'line': number, **{
            key: event[key] for key in ('e', 'at', 'status', 'pane', 'delivery') if key in event
        }})
    connection = sqlite3.connect(Path(database).resolve().as_uri() + '?mode=ro', uri=True)
    connection.row_factory = sqlite3.Row
    try:
        connection.execute('BEGIN')
        requests = []
        for item in dict.fromkeys(request_ids):
            capture = captures.get(item)
            if not capture or capture.get('source') != 'bot:' + bot_id:
                requests.append({'id': item, 'error': 'outside_bot_scope' if capture else 'not_captured'})
                continue
            rows = connection.execute('''SELECT e.id,e.kind,e.state,e.action_id,e.result_code,e.created_at
                FROM action_evidence e JOIN action_evidence_requests r ON r.evidence_id=e.id
                WHERE e.bot_id=? AND r.request_id=? ORDER BY e.id''', (bot_id, item)).fetchall()
            history = histories[item]
            status = 'new'
            for event in history:
                if event['e'] == 'status':
                    status = event['status']
                elif event['e'] == 'assign' and status not in ('ready', 'done', 'dropped'):
                    status = 'assigned'
            requests.append({
                'id': item, 'message_id': capture.get('msgId'), 'status': status,
                'history': history, 'action_count': len(rows),
                'actions_by_kind_state': dict(Counter(row['kind'] + ':' + row['state'] for row in rows)),
                'delivery_events': [dict(row) for row in rows if row['kind'] == 'delivery'],
                'first_action': dict(rows[0]) if rows else None,
                'last_action': dict(rows[-1]) if rows else None,
                'stages': {
                    'intake': 'captured',
                    'assignment': 'recorded' if any(e['e'] == 'assign' for e in history) else 'absent',
                    'delivery': 'receipt_recorded' if any(r['kind'] == 'delivery' and r['state'] == 'received' for r in rows) else 'unproven',
                    'worker_acknowledgement': 'unproven', 'task_execution': 'unproven',
                    'tests': 'unproven', 'loaded_release': 'unproven',
                    'product_verified': 'unproven', 'owner_acceptance': 'unproven',
                },
            })
        return {'bot_id': bot_id, 'generated_at': datetime.now(timezone.utc).isoformat(),
                'ledger_sha256': hashlib.sha256(raw).hexdigest(),
                'scope_recorded_statuses': dict(Counter(scope.values())),
                'database_snapshot_max_event_id': connection.execute('SELECT MAX(id) FROM action_evidence').fetchone()[0],
                'requests': requests, 'omitted_requests': 0,
                'coverage': 'Complete indexed action counts for explicit requests. Platform tools, turns and delivery receipts only; no arbitrary shell, semantic acknowledgement, scheduling cause or product-completion proof. Ledger statuses are recorded declarations, not independently verified outcomes. Ledger and database are separate snapshots.'}
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ledger', required=True, type=Path)
    parser.add_argument('--database', required=True, type=Path)
    parser.add_argument('--bot', required=True)
    parser.add_argument('--request', action='append', required=True)
    args = parser.parse_args()
    print(json.dumps(audit(args.ledger, args.database, args.bot, args.request), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
