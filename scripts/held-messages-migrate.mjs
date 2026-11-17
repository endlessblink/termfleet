#!/usr/bin/env node
// Dry run only: reads the held-messages folder and prints what a clean-up WOULD do with each leftover file.
// It never writes, moves or deletes anything, and has no "apply" switch on purpose (17 Nov 2026: 15 leftover
// files back to 26 Oct). Message text is never printed; only counts, ages, terminal ids and sender bot ids.
//
//   node scripts/held-messages-migrate.mjs            the real folder
//   node scripts/held-messages-migrate.mjs --dir X    another folder (tests)
//   node scripts/held-messages-migrate.mjs --json     the same plan as JSON
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const defaultDir = (env = process.env) => path.join(env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'terminal-workspace', 'held-messages');

const senderOf = (text) => /\(bot:([0-9a-f]{6,})\)/.exec(String(text || '').slice(0, 400))?.[1] || null;
function rowsOf(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }); } catch { return null; }
}
function facts(rows, now) {
  const good = (rows || []).filter((row) => row && typeof row.text === 'string');
  const times = good.map((row) => Number(row.at)).filter(Number.isFinite);
  return {
    rows: good.length, unreadable: (rows || []).length - good.length,
    senders: [...new Set(good.map((row) => senderOf(row.text)).filter(Boolean))],
    fromOtherAgents: good.filter((row) => !senderOf(row.text)).length,
    oldest: times.length ? new Date(Math.min(...times)).toISOString() : null,
    newest: times.length ? new Date(Math.max(...times)).toISOString() : null,
    ageDays: times.length ? Math.floor((now - Math.max(...times)) / 86_400_000) : null,
  };
}
const paneOf = (name) => name.replace(/\.jsonl.*$/, '');

/** The plan for one folder. Pure read; returns one entry per leftover with the action a clean-up would take. */
export function planHeldMigration({ dir = defaultDir(), now = Date.now() } = {}) {
  let names;
  try { names = fs.readdirSync(dir).sort(); } catch { return { dir, missing: true, items: [] }; }
  const items = [];
  const archives = new Map();
  const archiveRoot = path.join(dir, 'quarantine');
  for (const id of fs.existsSync(archiveRoot) ? fs.readdirSync(archiveRoot).sort() : []) {
    let manifest = null;
    try { manifest = JSON.parse(fs.readFileSync(path.join(archiveRoot, id, 'manifest.json'), 'utf8')); } catch { /* reported below */ }
    const files = fs.readdirSync(path.join(archiveRoot, id));
    archives.set(id, { id, manifest, files, claimed: false });
  }
  for (const name of names) {
    const file = path.join(dir, name);
    let stat;
    try { stat = fs.statSync(file); } catch { continue; }
    if (!stat.isFile() || name === '.told.json') continue;
    const base = { file: name, pane: paneOf(name), bytes: stat.size };
    if (name.endsWith('.jsonl.quarantine')) {
      let marker = null;
      try { marker = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* unreadable */ }
      const archive = marker && archives.get(marker.id);
      if (!archive?.manifest) { items.push({ ...base, kind: 'marker-without-archive', action: 'LEAVE', why: 'the marker names no readable archive; a person must look before anything is touched' }); continue; }
      archive.claimed = true;
      const targets = Array.isArray(archive.manifest.targets) ? archive.manifest.targets : [];
      const senders = [...new Set(targets.map((target) => target.sender).filter(Boolean))];
      const told = senders.filter((sender) => archive.files.includes(`status-${sender}.json`));
      let intact = true;
      for (const entry of archive.manifest.files || []) {
        try { if (createHash('sha256').update(fs.readFileSync(path.join(archiveRoot, archive.id, entry.saved))).digest('hex') !== entry.sha256) intact = false; } catch { intact = false; }
      }
      items.push({ ...base, kind: 'closed-archived', archive: archive.id, rows: targets.length, receiptState: archive.manifest.receiptState || null,
        closedAt: Number.isFinite(archive.manifest.quarantinedAt) ? new Date(archive.manifest.quarantinedAt).toISOString() : null,
        senders, sendersRecorded: told, fromOtherAgents: targets.filter((target) => !target.sender).length, intact,
        action: intact ? 'KEEP-ARCHIVE' : 'LEAVE',
        why: intact ? 'already ended as not delivered and archived byte for byte; the words stay on file, nothing is sent, nobody is told again'
          : 'archived bytes do not match the manifest; a person must look' });
      continue;
    }
    if (name.endsWith('.received')) {
      const info = facts(rowsOf(file), now);
      items.push({ ...base, kind: 'read-by-agent', ...info, action: 'WOULD-MOVE', to: `settled/${name}`,
        why: 'the agent read these (receipt proven at the time); the record is done and only clutters the live folder' });
      continue;
    }
    if (name.endsWith('.undelivered')) {
      const info = facts(rowsOf(file), now);
      items.push({ ...base, kind: 'legacy-undelivered', ...info, action: 'WOULD-ARCHIVE', to: 'quarantine/<new id>/queued.jsonl + manifest.json',
        why: 'filed by the October code as never delivered; its terminal is long gone. Archive with a manifest; too old to tell the senders again' });
      continue;
    }
    if (name.endsWith('.jsonl') || name.endsWith('.jsonl.inflight')) {
      const info = facts(rowsOf(file), now);
      items.push({ ...base, kind: name.endsWith('.inflight') ? 'live-attempted' : 'live-waiting', ...info, action: 'LEAVE',
        why: 'still in the live queue; the running service owns it' });
      continue;
    }
    items.push({ ...base, kind: 'other', action: 'LEAVE', why: 'not a file this clean-up knows; left alone' });
  }
  for (const archive of archives.values()) {
    if (!archive.claimed) items.push({ file: `quarantine/${archive.id}`, pane: archive.manifest?.pane || null, kind: 'archive-without-marker', action: 'LEAVE', why: 'no marker points at this archive; left alone' });
  }
  const count = (action) => items.filter((item) => item.action === action).length;
  return { dir, missing: false, items, summary: { files: items.length, keepArchive: count('KEEP-ARCHIVE'), wouldMove: count('WOULD-MOVE'), wouldArchive: count('WOULD-ARCHIVE'), leave: count('LEAVE') } };
}

export function renderHeldMigration(plan) {
  if (plan.missing) return `DRY RUN. ${plan.dir} does not exist. Nothing to do.`;
  const lines = [`DRY RUN: nothing is changed. Folder: ${plan.dir}`, ''];
  for (const item of plan.items) {
    const detail = [
      item.rows != null ? `${item.rows} message${item.rows === 1 ? '' : 's'}` : null,
      item.newest ? `newest ${item.newest.slice(0, 16)}Z` : item.closedAt ? `closed ${item.closedAt.slice(0, 16)}Z` : null,
      item.ageDays != null ? `${item.ageDays} days old` : null,
      item.senders?.length ? `from bots ${item.senders.join(', ')}` : null,
      item.fromOtherAgents ? `${item.fromOtherAgents} from terminal agents` : null,
      item.receiptState ? `receipt ${item.receiptState}` : null,
      item.sendersRecorded ? `sender status recorded for ${item.sendersRecorded.length} of ${item.senders.length}` : null,
    ].filter(Boolean).join('; ');
    lines.push(`${item.action.padEnd(13)} ${item.kind}`);
    lines.push(`  file: ${item.file}`);
    if (detail) lines.push(`  ${detail}`);
    if (item.to) lines.push(`  would go to: ${item.to}`);
    lines.push(`  why: ${item.why}`, '');
  }
  const s = plan.summary;
  lines.push(`Summary: ${s.files} leftovers. Keep as archived: ${s.keepArchive}. Would move (already read): ${s.wouldMove}. Would archive (legacy, never delivered): ${s.wouldArchive}. Left alone: ${s.leave}.`);
  lines.push('No message is re-sent and no sender is told again by any of these steps.');
  return lines.join('\n');
}

const startedAsCommand = (() => { try { return fs.realpathSync(process.argv[1] ?? '') === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (startedAsCommand) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--dir');
  const plan = planHeldMigration({ dir: at >= 0 ? path.resolve(args[at + 1]) : defaultDir() });
  process.stdout.write((args.includes('--json') ? JSON.stringify(plan, null, 2) : renderHeldMigration(plan)) + '\n');
}
