// The whole bridge suite as a ship gate. Known failures are a stored, named list (suite-baseline.json) that can only shrink:
// a ship stops on a failure that is not on the list (after one rerun of only those tests), on a listed test that no longer runs,
// on a listed test that now passes (it must leave the list in the same commit), and on a list that grew past the live release's.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const SUITE_GLOBS = ['termcontrol/test', 'tests'];
export const BASELINE_FILE = 'scripts/lib/suite-baseline.json';
export const key = (e) => `${e.file}::${e.test}`;

/** Every test file of the whole suite, relative to the checkout. */
export function suiteFiles(repo) {
  return SUITE_GLOBS.flatMap((dir) => { try { return fs.readdirSync(path.join(repo, dir)).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `${dir}/${f}`); } catch { return []; } });
}

/** The reporter the gate runs the suite with: one JSON line per test (suite-reporter.mjs). */
export const REPORTER = new URL('./suite-reporter.mjs', import.meta.url).pathname;

/** Each test of a run by file and name: 'pass', 'fail' or 'cancelled'. A name that both passed and failed counts as failed. */
export function suiteResults(lines) {
  const out = new Map(), rank = { pass: 0, cancelled: 1, fail: 2 };
  for (const line of String(lines || '').split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (!e || !e.file || typeof e.test !== 'string' || !(e.result in rank)) continue;
    const k = `${e.file}::${e.test}`, was = out.get(k);
    if (!was || rank[e.result] > rank[was]) out.set(k, e.result);
  }
  return out;
}

export const baselineSha256 = (list) => createHash('sha256').update(JSON.stringify(list)).digest('hex');

/**
 * The verdict. `rerun` holds the results of running only the new failures once more (a timing fluke passes there).
 * `liveList` is the live release's list (null before the first release that has one).
 */
export function judgeSuite(results, list, { rerun = new Map(), liveList = null } = {}) {
  const listed = new Set(list.map(key)), reasons = [];
  const failing = [...results].filter(([, s]) => s !== 'pass').map(([k]) => k);
  const newFailures = failing.filter((k) => !listed.has(k) && rerun.get(k) !== 'pass');
  // TF-234: a test that failed and then passed on its one rerun is named, so it can be recorded on its issue.
  const passedOnRerun = failing.filter((k) => !listed.has(k) && rerun.get(k) === 'pass');
  const passedListed = [...listed].filter((k) => results.get(k) === 'pass');
  const goneListed = [...listed].filter((k) => !results.has(k));
  const grown = liveList ? [...listed].filter((k) => !new Set(liveList.map(key)).has(k)) : [];
  for (const k of newFailures) reasons.push(`new failure: ${k}`);
  for (const k of passedListed) reasons.push(`passes now, remove it from the list: ${k}`);
  for (const k of goneListed) reasons.push(`listed but no longer runs (it left the list without passing): ${k}`);
  for (const k of grown) reasons.push(`the list grew past the live release's: ${k}`);
  return { ok: reasons.length === 0, reasons, tests: results.size, failing: failing.length, newFailures, passedOnRerun, passedListed, goneListed, grown };
}
