// A node --test reporter for the whole-suite gate: one JSON line per test with its file, name and result. (The built-in TAP and
// JUnit reports do not say which file a passing test is in, and the gate names every test by file and name.)
import path from 'node:path';

export default async function* suiteReporter(source) {
  for await (const event of source) {
    if (!['test:pass', 'test:fail'].includes(event.type)) continue;
    const d = event.data || {};
    if (d.details?.type === 'suite') continue;
    const cancelled = event.type === 'test:fail' && /cancelledByParent/.test(String(d.details?.error?.failureType || ''));
    const file = d.file ? path.relative(process.cwd(), d.file) : null;
    yield `${JSON.stringify({ file, test: d.name, nesting: d.nesting || 0, result: event.type === 'test:pass' ? 'pass' : cancelled ? 'cancelled' : 'fail', skip: Boolean(d.skip) })}\n`;
  }
}
