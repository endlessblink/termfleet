#!/usr/bin/env node
// Prints a bot's chat, one row per line, from wherever it lives (the old file or the record). Read-only.
//   node scripts/chat-rows.mjs <bot folder>
import { chatStore } from '../termcontrol/bridge/chat-store.mjs';

try { process.stdout.write(chatStore(process.argv[2]).text()); }
catch (error) { console.error(String(error.message || error)); process.exitCode = 1; }
