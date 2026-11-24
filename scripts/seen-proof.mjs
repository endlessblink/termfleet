#!/usr/bin/env node
// "Seen it" proof (Noam 2026-11-02): reads his REAL bot chat record, never a test double. Passes only when every --expect text is in a row after --since
// and the bot answered after it. Writes docs/proofs/seen-<time>.json to cite as evidence for termfleet-asks done|ready.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSeen } from './lib/seen-proof.mjs';
import { chatStore } from '../termcontrol/bridge/chat-store.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2); const all = (k) => args.flatMap((a, i) => (a === `--${k}` ? [args[i + 1]] : []));
const [bot] = all('bot'); const expects = all('expect'); const [sinceRaw] = all('since'); const noReply = args.includes('--no-reply');
if (!bot || !expects.length || !sinceRaw) { console.error('Need --bot <id|name> --expect "<text>" [--expect ...] --since <ISO time or ms> [--no-reply]'); process.exit(2); }
const since = /^\d+$/.test(sinceRaw) ? Number(sinceRaw) : Date.parse(sinceRaw);
const base = path.join(os.homedir(), '.config/termcontrol/bots');
let id = bot;
if (!fs.existsSync(path.join(base, id, 'bot.json'))) {
  id = fs.readdirSync(base).find((d) => { try { return JSON.parse(fs.readFileSync(path.join(base, d, 'bot.json'), 'utf8')).name === bot; } catch { return false; } });
  if (!id) { console.error(`No bot "${bot}".`); process.exit(2); }
}
const rows = chatStore(path.join(base, id)).text().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const result = checkSeen({ rows, expects, since, needReply: !noReply });
const dir = path.join(here, '..', 'docs', 'proofs'); fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `seen-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
fs.writeFileSync(file, JSON.stringify({ at: Date.now(), bot: id, since, expects, ...result }, null, 1));
if (!result.passed) { console.error(`NOT SEEN on the real chat: missing ${JSON.stringify(result.missing)}${result.replied ? '' : '; the bot has not answered after it'}\nProof file (failed): ${file}`); process.exit(1); }
console.log(`SEEN on the real chat. Proof: ${file}`);
