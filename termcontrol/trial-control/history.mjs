import { readFileSync, existsSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { workspace, capture, digest } from '../core/import/snapshot.mjs';
import { sourceItems } from '../core/import/index.mjs';
import { encode } from '../core/envelope.mjs';
import { TRIAL_BOT_ID } from './switch.mjs';

export function boundaryDigest(backup, audit = [], botId = TRIAL_BOT_ID) {
  const { items, receipt } = sourceItems(backup, botId);
  const bot = JSON.parse(readFileSync(join(backup, 'bot.json'), 'utf8'));
  const ignored = new Set(audit.map(encode));
  const retained = items.filter(item => !(item.store === 'chat' && ignored.delete(encode(item.original))));
  // Capture time is not identity; retained picture bytes and missing status are.
  return digest(encode({ items: retained, bot, attachments: receipt.attachments }));
}
export function saveBoundary(directory, snapshot, value, audit = []) {
  const file = join(directory, 'history-boundary.json'), temporary = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temporary, JSON.stringify({ version: 1, snapshot, digest: value, audit }), { mode: 0o600, flag: 'wx' });
  renameSync(temporary, file);
}
export function historyBoundary({ botId = TRIAL_BOT_ID, directory, botDirectory, ledgerFile, ownerWordsFile }) {
  function config() {
    if (!existsSync(join(directory, 'runtime.json'))) return null;
    const runtime = JSON.parse(readFileSync(join(directory, 'runtime.json'), 'utf8'));
    return runtime.historySnapshot ? runtime : null;
  }
  const read = () => JSON.parse(readFileSync(join(directory, 'history-boundary.json'), 'utf8'));
  function current(audit) {
    const temporary = workspace();
    try { return boundaryDigest(capture({ directory: temporary, botDirectory, ledgerFile, ownerWordsFile }), audit, botId); }
    finally { rmSync(temporary, { recursive: true, force: true }); }
  }
  return {
    matches() {
      const runtime = config(); if (!runtime) return true; // Empty private fixtures only.
      const boundary = read();
      return boundary.version === 1 && boundary.snapshot === runtime.historySnapshot && boundary.digest === current(boundary.audit || []);
    },
    recordAudit(entry) {
      if (!config()) return;
      if (entry.role !== 'note') throw Error('Only exact transfer audit notes may be excluded');
      const boundary = read();
      saveBoundary(directory, boundary.snapshot, boundary.digest, [...(boundary.audit || []), entry]);
    },
  };
}
