// A clean aggregate signal is supporting evidence, never whole-item acceptance.
export function assessProofSignals(output, config) {
  const entries = Object.entries(config?.signals || {});
  const invalid = reason => ({ valid: false, reason, failing: [], items: entries.map(([id]) => ({id, verdict:'UNVERIFIED', reason})) });
  if (!Number.isSafeInteger(config?.minReplies) || config.minReplies < 1 || !entries.length
    || entries.some(([, columns]) => !Array.isArray(columns) || !columns.length || columns.some(name => typeof name !== 'string' || !name) || new Set(columns).size !== columns.length)) return invalid('invalid required signal configuration');
  const lines = String(output).split(/\r?\n/), header = lines[0].split('\t');
  if (header[0] !== 'bot' || new Set(header).size !== header.length) return invalid('missing or duplicate scorecard columns');
  const totals = lines.filter(line => line.split('\t')[0] === 'TOTAL').map(line => line.split('\t'));
  if (totals.length !== 1 || totals[0].length !== header.length) return invalid('missing, duplicate or incomplete TOTAL row');
  const required = new Set(['replies', ...entries.flatMap(([, columns]) => columns)]), values = {};
  for (const name of required) {
    const index = header.indexOf(name), cell = totals[0][index];
    if (index < 0 || !/^(0|[1-9]\d*)$/.test(cell || '') || !Number.isSafeInteger(Number(cell))) return invalid(`missing or invalid required count: ${name}`);
    values[name] = Number(cell);
  }
  const items = entries.map(([id, columns]) => ({ id, replies: values.replies,
    verdict: values.replies < config.minReplies ? 'NOT ENOUGH DATA' : columns.some(name => values[name] > 0) ? 'NOT CLEAN' : 'CLEAN',
    counts: Object.fromEntries(columns.map(name => [name, values[name]])) }));
  return { valid: true, items, failing: items.filter(item => item.verdict === 'NOT CLEAN').map(item => item.id) };
}

export function proofWindowDays(args) {
  const index = args.indexOf('--days');
  if (index < 0) return 1;
  const value = args[index + 1];
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value || '') || !Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) > 365) throw Error('days must be positive and at most 365');
  return Number(value);
}
