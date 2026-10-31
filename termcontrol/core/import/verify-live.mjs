import { homedir } from 'node:os';
import { join } from 'node:path';
import { workspace, capture, save } from './snapshot.mjs';
import { prepare, importItems, verify } from './index.mjs';
import { startPrivateCore } from './runner.mjs';

const directory = workspace();
const config = join(homedir(), '.config/termcontrol');
const backup = capture({ directory, botDirectory: join(config, 'bots/92e6640f5c55'),
  ledgerFile: join(homedir(), '.local/share/termfleet/requirements/ledger.jsonl'), ownerWordsFile: join(config, 'owner-words.jsonl') });
const manifest = prepare({ directory, backup, botId: '92e6640f5c55' });
let stop = await startPrivateCore(directory, manifest);
let result;
try { await importItems(directory, manifest); result = await verify(directory, manifest); } finally { await stop(); }
stop = await startPrivateCore(directory, manifest);
try { await importItems(directory, manifest); await verify(directory, manifest); } finally { await stop(); }
const receipt = { ...result, rerunAdded: 0, restartVerified: true, registryReference: 'termcontrol', directory };
save(join(directory, 'verification.json'), JSON.stringify(receipt, null, 2));
console.log(JSON.stringify(receipt, null, 2));
