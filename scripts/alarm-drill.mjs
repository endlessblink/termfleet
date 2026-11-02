#!/usr/bin/env node
// Daily drill (research-backed): breaks a private world on purpose and proves every alarm fires. If any detector is deaf, Noam is told.
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { drill } from './lib/alarm-drill.mjs';
import { Push } from '../termcontrol/bridge/push.mjs';
const { results, failed } = drill();
const dir = path.join(os.homedir(), '.config', 'termcontrol', 'health'); fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'drill-last.json'), JSON.stringify({ at: Date.now(), passed: results.length - failed.length, total: results.length, failed: failed.map((f) => f.name) }));
if (failed.length) { new Push().notify({ title: 'TermControl: an alarm failed its daily drill', body: `Deaf detector(s): ${failed.map((f) => f.name).join(', ')}`, url: '/', force: true }).catch(() => {}); process.exitCode = 1; }
console.log(`${results.length - failed.length}/${results.length} alarms fired as expected${failed.length ? `; FAILED: ${failed.map((f) => f.name).join(', ')}` : ''}`);
