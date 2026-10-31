import { readFileSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { prepareHistory } from './prepare-history.mjs';
import { provision } from './provision.mjs';
import { historyBoundary } from './history.mjs';
import { syncDirectory } from '../core/import/snapshot.mjs';

/** Prepare a retained record without changing either the old bot or prior trials.
 * The controller blocks old ingress and proves idle before calling this function.
 * Sibling records keep the existing private parent and short Unix-socket paths.
 */
export async function prepareFreshTrial({ botId, botName, directory, botDirectory, ledgerFile, ownerWordsFile, progress = () => {} }) {
  const options = JSON.parse(readFileSync(join(directory, 'runtime.json'), 'utf8'));
  const result = await prepareHistory({ botId, parent: dirname(directory), botDirectory, ledgerFile, ownerWordsFile, progress });
  await provision({ botId, botName, directory: result.directory, cwd: options.cwd, provider: options.provider, model: options.model, helpers: options.helpers ?? 16 });
  if (options.env) {
    const file = join(result.directory, 'runtime.json');
    const runtime = JSON.parse(readFileSync(file, 'utf8'));
    const temporary = `${file}.${randomUUID()}.tmp`;
    const fd = openSync(temporary, 'wx', 0o600);
    try { writeFileSync(fd, JSON.stringify({ ...runtime, env: options.env })); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temporary, file); syncDirectory(result.directory);
  }
  const boundary = historyBoundary({ botId, directory: result.directory, botDirectory, ledgerFile, ownerWordsFile });
  if (!boundary.matches()) throw Error('The old chat changed while copying. It is unchanged by the trial; try Start again once it is idle.');
  const manifest = JSON.parse(readFileSync(join(result.directory, 'manifest.json'), 'utf8'));
  const moved = manifest.entries.filter(entry => entry.envelope.payload.legacy.store === 'helpers' && entry.envelope.payload.legacy.original.state === 'observed')
    .map(entry => ({ key: entry.locator.slice('bot.json:/helperEvents/'.length), itemId: entry.id }));
  progress({ phase: 'ready', completed: manifest.entries.length, total: manifest.entries.length });
  return { directory: result.directory, snapshot: manifest.snapshot, moved };
}
