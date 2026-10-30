// Replace only the exact task-owned revision; this does not signal or restart a service.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
assert.deepEqual(process.argv.slice(2), ['--replace-reviewed']);
const name = 'zzz-request-workflow-20261030.conf';
const source = path.join(path.dirname(fileURLToPath(import.meta.url)), name);
const target = path.join(os.homedir(), '.config/systemd/user/termcontrol.service.d', name);
const oldHash = 'd9245b038b11898fca7e1bf6dd81d2fbdea6bd56d89e29a395e12bb1f7b86be2';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const original = fs.readFileSync(target), bytes = fs.readFileSync(source);
assert.equal(hash(original), oldHash, 'only the exact previous task-owned override may be replaced');
assert.match(bytes.toString(), /TC_PAUSE_AUTOMATIC_ACTIONS=1 TC_NO_WAITING_NOTIFY=1/);
assert.match(bytes.toString(), /request-workflow-20261030-03\/termcontrol\/bridge\/server\.mjs/);
assert.match(bytes.toString(), /TimeoutStopSec=infinity\nSendSIGKILL=no/);
const temporary = target + '.reviewed-03.tmp';
const fd = fs.openSync(temporary, 'wx', 0o600);
try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
assert.equal(hash(fs.readFileSync(target)), oldHash, 'override changed during preparation');
fs.renameSync(temporary, target);
const dir = fs.openSync(path.dirname(target), 'r');
try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
assert.deepEqual(fs.readFileSync(target), bytes);
console.log(JSON.stringify({ replaced: target, previous_sha256: oldHash, sha256: hash(bytes), service_changed: false }));
