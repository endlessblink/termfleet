// Match the loaded bridge's declared graph without importing the server.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const root = path.resolve(process.argv[2] || '.');
const bridge = path.join(root, 'termcontrol/bridge');
const server = fs.readFileSync(path.join(bridge, 'server.mjs'), 'utf8');
const match = server.match(/source_sha256:\s*createHash\('sha256'\)\.update\(\[([^\]]+)\]\.map/);
assert.ok(match, 'declared source graph must be explicit');
const names = [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
assert.ok(names.length > 20);
const entries = names.map(name => ({ name, bytes: fs.readFileSync(path.join(bridge, name)) }));
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
console.log(JSON.stringify({ root, observed_at: new Date().toISOString(),
  source_sha256: sha256(entries.map(entry => entry.bytes.toString('utf8')).join('\n')),
  files: entries.map(entry => ({ name: entry.name, sha256: sha256(entry.bytes) })) }, null, 2));
