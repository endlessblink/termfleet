import { viewHref } from '../../../termcontrol/bridge/question-view.mjs';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
const target=process.argv.includes('--app')?'actual-ui.html':'actual-ui-review.html';
const href = viewHref(fileURLToPath(new URL(target, import.meta.url)));
if (!href) throw new Error('Preview could not be linked');
console.log(`https://control.in-theflow.com${href}`);
if (process.argv.includes('--verify')) {
  const response = await fetch(`https://control.in-theflow.com${href}`);
  if (!response.ok) throw new Error(`Preview returned HTTP ${response.status}`);
  const delivered = await response.text();
  const source = await fs.readFile(new URL(target, import.meta.url), 'utf8');
  if (delivered !== source) throw new Error('Delivered preview differs from source');
  console.log(`PASS: public preview HTTP ${response.status}, exact source match, SHA-256 ${crypto.createHash('sha256').update(delivered).digest('hex')}`);
}
