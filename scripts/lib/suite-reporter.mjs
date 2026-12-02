// A node --test reporter for the whole-suite gate: one JSON line per test with its file, name and result. (The built-in TAP and
// JUnit reports do not say which file a passing test is in, and the gate names every test by file and name.)
import path from 'node:path';

// Do not serialize Error wholesale: assertions can embed whole source files,
// buffers and request bodies in actual/expected or their formatted message.
function safeMessage(value) {
  return String(value || '').split(/\n\s*(?:Input:|actual:|expected:)|\n\s*\n/)[0].slice(0, 800)
    .replace(/\b(Bearer|Basic)\s+[^\s,'";]+/gi, '$1 [redacted]')
    .replace(/\b(token|password|secret|api[_-]?key|authorization)\s*[:=]\s*[^\s,'";]+/gi, '$1=[redacted]')
    .replace(/\/home\/[^\s'"),]+/g, '<home-path>')
    .replace(/\/tmp\/[^\s'"),]+/g, '<temporary-path>')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .slice(0, 800);
}

function errorDetails(error, depth = 0) {
  if (!error) return undefined;
  const out = { message: safeMessage(error.message || error) };
  for (const field of ['name', 'code', 'failureType', 'operator']) {
    if (typeof error[field] === 'string') out[field] = safeMessage(error[field]).slice(0, 100);
  }
  for (const field of ['actual', 'expected']) {
    if (error[field] === null || ['number', 'boolean'].includes(typeof error[field])) out[field] = error[field];
  }
  if (depth < 1 && error.cause && error.cause !== error) out.cause = errorDetails(error.cause, depth + 1);
  return out;
}

const locationOf = (d, file) => ({ file, ...(Number.isInteger(d.line) ? { line: d.line } : {}), ...(Number.isInteger(d.column) ? { column: d.column } : {}) });

export default async function* suiteReporter(source) {
  for await (const event of source) {
    // Node reports late uncaught activity separately from its file-level fail.
    // No result/test fields: suiteResults ignores these explanatory records.
    if (event.type === 'test:diagnostic' && /(?:asynchronous activity|uncaughtException|unhandledRejection)/.test(event.data?.message || '')) {
      const d = event.data, file = d.file ? path.relative(process.cwd(), d.file) : null;
      yield `${JSON.stringify({ kind: 'diagnostic', diagnostic: { message: safeMessage(d.message), location: locationOf(d, file) } })}\n`;
      continue;
    }
    if (!['test:pass', 'test:fail'].includes(event.type)) continue;
    const d = event.data || {};
    if (d.details?.type === 'suite') continue;
    const cancelled = event.type === 'test:fail' && /cancelledByParent/.test(String(d.details?.error?.failureType || ''));
    const file = d.file ? path.relative(process.cwd(), d.file) : null;
    const diagnostic = event.type === 'test:fail' ? { ...errorDetails(d.details?.error), location: locationOf(d, file) } : undefined;
    yield `${JSON.stringify({ file, test: d.name, nesting: d.nesting || 0, result: event.type === 'test:pass' ? 'pass' : cancelled ? 'cancelled' : 'fail', skip: Boolean(d.skip), ...(diagnostic ? { diagnostic } : {}) })}\n`;
  }
}
