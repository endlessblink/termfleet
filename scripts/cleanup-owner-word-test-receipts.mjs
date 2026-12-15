// Run only after exact-file access has been granted. Inspection produces a
// sanitized review; applying that review never reads the receipt signing key.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectSyntheticReceipts, invalidateReviewedSyntheticReceipts } from './lib/owner-word-test-cleanup.mjs';

const log = path.join(os.userInfo().homedir, '.config/termcontrol/owner-words.jsonl');
const [mode, reviewPath] = process.argv.slice(2);
if (!['inspect', 'apply'].includes(mode) || !reviewPath || !path.isAbsolute(reviewPath)) {
  throw Error('Usage: node scripts/cleanup-owner-word-test-receipts.mjs inspect|apply /absolute/review.json');
}
if (mode === 'inspect') {
  const review = inspectSyntheticReceipts(log);
  fs.writeFileSync(reviewPath, JSON.stringify(review, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify({ reviewPath, entries: review.entries.map(({ id, botId, fixture, at, state }) => ({ id, botId, fixture, at, state })) }, null, 2));
} else {
  const review = JSON.parse(fs.readFileSync(reviewPath, 'utf8'));
  if (review.path !== log || fs.existsSync(`${reviewPath}.applied.json`)) throw Error('The review target changed or already has a cleanup receipt');
  const receipt = invalidateReviewedSyntheticReceipts(review);
  fs.writeFileSync(`${reviewPath}.applied.json`, JSON.stringify({ at: new Date().toISOString(), ...receipt }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify(receipt, null, 2));
}
