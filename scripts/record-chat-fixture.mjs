#!/usr/bin/env node
// node scripts/record-chat-fixture.mjs <botId> <fromRow> <toRow> <out.jsonl>
// Copies a window of one real bot chat (read-only) into a test fixture so it can be replayed against every change (S2.26).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chatStore } from '../termcontrol/bridge/chat-store.mjs';
const [bot, from, to, out] = process.argv.slice(2);
if (!bot || !out) { console.error('usage: record-chat-fixture.mjs <botId> <fromRow> <toRow> <out.jsonl>'); process.exit(2); }
const rows = chatStore(path.join(os.homedir(), '.config/termcontrol/bots', bot)).text().split('\n').filter(Boolean);
const slice = rows.slice(Number(from), Number(to) + 1);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, slice.join('\n') + '\n');
console.log(`${slice.length} rows -> ${out}`);
