#!/usr/bin/env node
// Imports the whole requests ledger into the task database (repeatable: events already stored are skipped). Run once, then the shadow keeps it in step.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore, importLedgerText, summarize } from '../termcontrol/bridge/task-store.mjs';
const text = fs.readFileSync(path.join(os.homedir(), '.local/share/termfleet/requirements/ledger.jsonl'), 'utf8');
const db = openStore(path.join(os.homedir(), '.local/share/termfleet/plan-tasks.db'));
const r = importLedgerText(db, text);
console.log(`imported ${r.events} new events; database now holds ${JSON.stringify(summarize(db))}`);
