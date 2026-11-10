#!/usr/bin/env node
// S2.24: prints, per bot, which stuck helper results are held on purpose and which may be lost. Changes nothing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyBot } from '../termcontrol/bridge/helper-event-classify.mjs';
import { readBotState } from '../termcontrol/bridge/bot-stores.mjs';
const root = path.join(os.homedir(), '.config', 'termcontrol', 'bots');
for (const id of fs.readdirSync(root)) {
  let bot; try { bot = readBotState(path.join(root, id)); } catch { continue; }
  const r = classifyBot(bot);
  if (r['held-by-design'].length || r['possibly-lost'].length)
    console.log(`${bot.name}: held on purpose ${r['held-by-design'].length}, possibly lost ${r['possibly-lost'].length}${r['possibly-lost'].length ? ' -> ' + r['possibly-lost'].map((e) => `${e.id}(${e.failed ?? 'no verdict'})`).join(', ') : ''}`);
}
