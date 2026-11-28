// Used by the desktop tests on their own synthetic folder: move a chat, or say one more line on a moved one. Never live data.
//   node move-chat-fixture.mjs move <folder> | say <folder> <row json> | erase <folder> <row id> | text <folder> | settle <folder>
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { moveToRecord, RecordKeeper } from '../../termcontrol/bridge/chat-record.mjs';
import { withFileMutationLock } from './helper-history.mjs';
import { chatStore } from '../../termcontrol/bridge/chat-store.mjs';

const [action, folder, value] = process.argv.slice(2);
if (!fs.realpathSync(folder).startsWith(fs.realpathSync(os.tmpdir()) + path.sep)) throw new Error('Only a temporary folder.');
if (action === 'move') console.log(JSON.stringify(await moveToRecord(folder, { approved: true })));
else if (action === 'say') withFileMutationLock(chatStore(folder).lock, () => chatStore(folder).append(JSON.parse(value)));
else if (action === 'erase') chatStore(folder).erase(value, { id: value, at: 1, role: 'operator', deleted: { at: 2 } });
else if (action === 'text') process.stdout.write(chatStore(folder).text());
else if (action === 'settle') { const keeper = new RecordKeeper({ retryMs: 50 }); keeper.keep(folder); while (fs.readdirSync(path.join(folder, 'record/inbox')).length) await new Promise((r) => setTimeout(r, 30)); keeper.close(); await new Promise((r) => setTimeout(r, 200)); }
process.exit(0);
