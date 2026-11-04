#!/usr/bin/env node
import fs from 'node:fs';
import { collectFromHeadlessBroker } from './lib/deployed-reply-evidence.mjs';

try {
  const repair = JSON.parse(fs.readFileSync(0, 'utf8'));
  const receipt = await collectFromHeadlessBroker(repair);
  process.stdout.write(JSON.stringify(receipt) + '\n');
} catch (error) {
  // Evidence errors may include private row contents or endpoint details; report only bounded gaps.
  const known = /^(authentication gap:|a verified headless|an explicitly supplied|the authorized private|the deployed service|the running service|deployed |immutable |exact |original |canonical |reply |full |the actual copy|service changed|the observation|unsupported |release |runtime |evidence |bot generation|the existing reply|an exact authenticated|private headless)/;
  const gap = known.test(String(error.message)) ? String(error.message).split('\n')[0].slice(0, 180) : 'The authenticated deployed observation could not be completed.';
  process.stdout.write(JSON.stringify({ state: 'unverified', gap }) + '\n');
  process.exitCode = 2;
}
