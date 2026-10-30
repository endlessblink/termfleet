import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const [root, expected] = process.argv.slice(2);
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const bytes = fs.readFileSync(path.join(root, 'release-manifest.json'));
assert.equal(hash(bytes), expected, 'reviewed manifest identity');
const manifest = JSON.parse(bytes);
for (const file of manifest.files) assert.equal(hash(fs.readFileSync(path.join(root, file.path))), file.sha256, `frozen source changed: ${file.path}`);
for (const file of [...manifest.dependencies.packages, ...manifest.dependencies.native]) assert.equal(hash(fs.readFileSync(path.join(manifest.canonical, file.path))), file.sha256, `shared dependency changed: ${file.path}`);
assert.equal(fs.realpathSync(path.join(root, 'termcontrol/data')), manifest.database_link.directory);
assert.equal(fs.realpathSync(path.join(root, 'node_modules')), manifest.dependencies.directory);
const database = fs.statSync(manifest.database_link.database);
assert.equal(String(database.ino), manifest.database_link.inode);
assert.equal(String(database.dev), manifest.database_link.device);
console.log(JSON.stringify({ verified: true, source_sha256: manifest.runtime.source_sha256,
  source_files: manifest.files.length, dependency_manifests: manifest.dependencies.packages.length,
  native_bindings: manifest.dependencies.native.length, database_inode_preserved: true }));
