// Explicit task-owned service override only. Never overwrites existing files or starts/stops services.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
assert.deepEqual(process.argv.slice(2), ['--install-reviewed']);
const name = 'zzz-request-workflow-20261030.conf';
const source = path.join(path.dirname(fileURLToPath(import.meta.url)), name);
const target = path.join(os.homedir(), '.config/systemd/user/termcontrol.service.d', name);
const bytes = fs.readFileSync(source);
assert.match(bytes.toString(), /TC_PAUSE_AUTOMATIC_ACTIONS=1/);
assert.match(bytes.toString(), /request-workflow-20261030-02\/termcontrol\/bridge\/server\.mjs/);
assert.match(bytes.toString(), /TimeoutStopSec=infinity\nSendSIGKILL=no/);
fs.mkdirSync(path.dirname(target), { recursive: true });
const fd = fs.openSync(target, 'wx', 0o600);
try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
const dir = fs.openSync(path.dirname(target), 'r');
try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
assert.deepEqual(fs.readFileSync(target), bytes);
console.log(JSON.stringify({ installed: target, exclusive: true, service_changed: false }));
