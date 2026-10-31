// Separate append-only receipts preserve enrollment and avoid racing helper registration.
import { readFileSync, openSync, writeFileSync, fsyncSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const fingerprint = helper => createHash('sha256').update(JSON.stringify(helper)).digest('hex');
const validReceipt = (receipt, paneId) => receipt?.version === 1 && receipt.paneId === paneId
  && receipt.daemonAbsent === true && Number.isFinite(receipt.closedAt) && receipt.closedAt > 0
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(receipt.requestId || '');

export function recordHelperClosure(dir, helper, receipt) {
  if (!helper?.paneId || helper.followed || !validReceipt(receipt, helper.paneId)) return false;
  const enrollment = fingerprint(helper);
  let current;
  try { current = JSON.parse(readFileSync(join(dir, 'helpers.json'), 'utf8')); } catch { return false; }
  if (!Array.isArray(current) || current.filter(h => h?.paneId === helper.paneId && !h.followed).length !== 1
    || !current.some(h => !h.followed && fingerprint(h) === enrollment)) return false;
  const fd = openSync(join(dir, 'helper-closures.jsonl'), 'a', 0o600);
  try { writeFileSync(fd, JSON.stringify({ ...receipt, enrollment }) + '\n'); fsyncSync(fd); }
  finally { closeSync(fd); }
  const parent = openSync(dir, 'r');
  try { fsyncSync(parent); } finally { closeSync(parent); }
  return true;
}

export function hasVerifiedHelperClosure(dir, helper) {
  if (!dir || !helper?.paneId || helper.followed) return false;
  try {
    const text = readFileSync(join(dir, 'helper-closures.jsonl'), 'utf8');
    if (!text.endsWith('\n') || text.length > 4 * 1024 * 1024) return false;
    const enrollment = fingerprint(helper);
    const receipts = text.trimEnd().split('\n').map(line => JSON.parse(line));
    return receipts.some(receipt => receipt.enrollment === enrollment && validReceipt(receipt, helper.paneId));
  } catch { return false; }
}
