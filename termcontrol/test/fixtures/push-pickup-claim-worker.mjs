import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Push } from '../../bridge/push.mjs';
import { privateHomeMounted } from '../../../scripts/lib/private-process-boundary.mjs';

const root = process.argv[2];
assert.ok(root?.startsWith('/tmp/') && fs.realpathSync(root) === root);
assert.ok(privateHomeMounted(path.join(root, 'home')));
const { owner, input } = JSON.parse(fs.readFileSync(path.join(root, 'claim-input.json'), 'utf8'));
const push = new Push({ dir: root, fetchImpl: () => { throw Error('Claim checks must not submit transport.'); } });
assert.ok(push.file.startsWith(root + path.sep));
process.stdout.write(JSON.stringify(push.claim(owner, input)));
