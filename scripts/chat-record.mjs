#!/usr/bin/env node
// Moves one bot's chat onto the conversation record, or back, on an explicit command. Nothing else ever does.
//   node scripts/chat-record.mjs status <bot id>
//   node scripts/chat-record.mjs on <bot id>      refused without Noam's approval record (new-base-approved.json)
//   node scripts/chat-record.mjs off <bot id>     back to the old chat file, with everything said meanwhile included
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { moveToRecord, moveToFile } from '../termcontrol/bridge/chat-record.mjs';
import { chatStore, onRecord, parseLines } from '../termcontrol/bridge/chat-store.mjs';
import { moveApproved } from '../termcontrol/bridge/move-approval.mjs';

const [action, id] = process.argv.slice(2);
const config = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
if (!['status', 'on', 'off'].includes(action) || !/^[0-9a-f]{12}$/.test(id || '')) { console.error('Usage: chat-record.mjs status|on|off <bot id>'); process.exit(2); }
const folder = path.join(config, 'bots', id);
try {
  const bot = JSON.parse(fs.readFileSync(path.join(folder, 'bot.json'), 'utf8'));
  const result = action === 'on' ? await moveToRecord(folder, { approved: moveApproved(path.join(config, 'new-base-approved.json'), id), botName: bot.name })
    : action === 'off' ? moveToFile(folder) : { ok: true };
  console.log(JSON.stringify({ ...result, bot: bot.name, store: onRecord(folder) ? 'record' : 'file', rows: parseLines(chatStore(folder).text()).length }));
} catch (error) { console.error(String(error.message || error)); process.exit(1); }
process.exit(0);
