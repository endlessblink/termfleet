#!/usr/bin/env node
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspace, capture, save } from '../core/import/snapshot.mjs';
import { prepare, importItems, verify } from '../core/import/index.mjs';
import { startPrivateCore } from '../core/import/runner.mjs';
import { boundaryDigest, saveBoundary } from './history.mjs';
import { TRIAL_BOT_ID } from './switch.mjs';

export async function prepareHistory({ botId = TRIAL_BOT_ID, parent, botDirectory, ledgerFile, ownerWordsFile, progress = () => {} }) {
  progress({ phase: 'copying', completed: 0, total: 0 });
  const directory = workspace({ parent: resolve(parent) });
  const backup = capture({ directory, botDirectory, ledgerFile, ownerWordsFile });
  const manifest = prepare({ directory, backup, botId });
  let stop = await startPrivateCore(directory, manifest), result;
  try {
    await importItems(directory, manifest, counts => progress({ phase: 'copying', ...counts }));
    progress({ phase: 'checking', completed: 0, total: manifest.entries.length });
    result = await verify(directory, manifest);
  } finally { await stop(); }
  stop = await startPrivateCore(directory, manifest);
  try {
    await importItems(directory, manifest, counts => progress({ phase: 'checking', ...counts }));
    await verify(directory, manifest);
  } finally { await stop(); }
  saveBoundary(directory, manifest.snapshot, boundaryDigest(backup, [], botId));
  const receipt = { directory, ...result, restartVerified: true, enabled: false, source: 'record-core/1' };
  save(join(directory, 'verification.json'), JSON.stringify(receipt));
  return receipt;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [parent, botDirectory, ledgerFile, ownerWordsFile] = process.argv.slice(2);
  if (![parent, botDirectory, ledgerFile, ownerWordsFile].every(Boolean)) throw Error('Usage: node prepare-history.mjs <private-parent> <old-bot-directory> <ledger-file> <owner-words-file>');
  console.log(JSON.stringify(await prepareHistory({ parent, botDirectory, ledgerFile, ownerWordsFile })));
}
