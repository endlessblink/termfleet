import { workflowScopeCurrent, readBotCallerMessages } from '../../scripts/lib/bot-caller.mjs';
import { foldRequirementsEvents, markItem, normId, record, slug, ITEM_STATUSES, normalizeRequirementOpenParts } from './requirements.mjs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { writeRequirementsAdvisory } from '../../scripts/lib/requirements-advisory.mjs';

const reply = (status, body) => ({ status, body });
const denied = () => reply(403, { ok: false, code: 'requirements_caller_denied', message: 'This request command needs the current authenticated bot turn and its own request item.' });
const invalid = () => reply(400, { ok: false, code: 'requirements_command_invalid', message: 'Use an own-item status with one exact R-id and its canonical evidence flags, or topic R-id[,R-id] <topic>.' });
const unsupported = command => reply(400, { ok: false, code: 'requirements_command_unsupported', message: `The scoped bot request route does not support ${String(command || 'this command')}. No request changed. Lock, reverify, assign, topic aliases and topic metadata require their separate verified authority.` });

function admitSnapshot(snapshot, requestedIds) {
  if (requestedIds !== undefined && (!Array.isArray(requestedIds) || !requestedIds.length || requestedIds.length > 100
    || requestedIds.some(id => typeof id !== 'string' || !/^R-\d+$/.test(id)) || new Set(requestedIds).size !== requestedIds.length)) {
    throw Object.assign(Error('Exact request scope required.'), { code: 'requirements_scope_invalid' });
  }
  if (requestedIds?.some(id => !snapshot.ledger.items.has(id))) {
    throw Object.assign(Error('Exact requested item is missing.'), { code: 'requirements_scope_missing' });
  }
  const quarantined = new Set(snapshot.quarantine.requestIds);
  if (requestedIds === undefined ? quarantined.size : requestedIds.some(id => quarantined.has(id))) {
    throw Object.assign(Error('Historical request authority requires reconciliation.'), { code: 'requirements_authority_quarantined' });
  }
  // A scoped reader cannot accidentally consume dispositions outside its grant.
  return requestedIds === undefined ? snapshot.ledger : { ...snapshot.ledger,
    items: new Map(requestedIds.map(id => [id, snapshot.ledger.items.get(id)])) };
}

export function loadStrictRequirementsLedger(dir, { requestedIds } = {}) {
  return admitSnapshot(loadStrictRequirementsSnapshot(dir), requestedIds);
}

export function loadStrictRequirementsSnapshot(dir) {
  const file = path.join(dir, 'ledger.jsonl');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Object.assign(Error('Ledger unavailable'), { code: 'requirements_ledger_invalid' });
    const bytes = fs.readFileSync(fd), text = bytes.toString('utf8'), events = [], captured = new Set(), capturedOrder = [], quarantineEvents = [];
    let quarantineThrough = 0;
    const invalidRow = () => { throw Object.assign(Error('Invalid canonical ledger event'), { code: 'requirements_ledger_invalid' }); };
    const strings = values => Array.isArray(values) && values.every(value => typeof value === 'string');
    const nonempty = value => typeof value === 'string' && value.trim().length > 0;
    const optional = (row, key, check) => row[key] === undefined || row[key] === null || check(row[key]);
    if (bytes.length > 64 * 1024 * 1024) invalidRow();
    if (text && !text.endsWith('\n')) throw Object.assign(Error('Incomplete ledger'), { code: 'requirements_ledger_invalid' });
    for (const line of text.split('\n').filter(Boolean)) {
      let event; try { event = JSON.parse(line); } catch { throw Object.assign(Error('Malformed ledger'), { code: 'requirements_ledger_invalid' }); }
      if (!event || Array.isArray(event) || typeof event.e !== 'string') throw Object.assign(Error('Malformed ledger event'), { code: 'requirements_ledger_invalid' });
      if (event.e === 'archive-stale') {
        const fields = ['v', 'at', 'recordedAt', 'e', 'before', 'keepIds', 'note', 'by'];
        if (Object.keys(event).length !== fields.length || Object.keys(event).some(key => !fields.includes(key)) || event.v !== 1
          || !['at', 'recordedAt', 'before'].every(key => Number.isSafeInteger(event[key]) && event[key] > 0)
          || !Array.isArray(event.keepIds) || event.keepIds.length > 1024 || new Set(event.keepIds).size !== event.keepIds.length
          || event.keepIds.some(id => typeof id !== 'string' || !/^R-\d+$/.test(id))
          || typeof event.note !== 'string' || event.note.length > 16384 || !nonempty(event.by) || event.by.length > 1024) invalidRow();
        // Unsupported retirement authority is retained, never applied. Its old
        // fold could only touch items already captured at this exact file row.
        // Quarantine all of them without interpreting exemptions or cutoffs.
        quarantineThrough = capturedOrder.length;
        quarantineEvents.push({ sha256: createHash('sha256').update(line).digest('hex'), capturedCount: quarantineThrough });
        continue;
      }
      const global = ['topic-meta', 'topic-alias', 'escalated'].includes(event.e);
      const itemEvent = ['capture', 'topic', 'assign', 'status', 'testing-handoff', 'lock', 'unlock', 'reverify', 'unfinished-stop'].includes(event.e);
      if ((!global && !itemEvent) || (itemEvent && !/^R-\d+$/.test(event.id || ''))
        || (event.e === 'capture' && (typeof event.source !== 'string' || typeof event.words !== 'string'))
        || (event.e === 'status' && !ITEM_STATUSES.includes(event.status))) throw Object.assign(Error('Invalid canonical ledger event'), { code: 'requirements_ledger_invalid' });
      if (!Number.isSafeInteger(event.at) || event.at <= 0
        || !optional(event, 'recordedAt', value => Number.isSafeInteger(value) && value > 0)
        || !optional(event, 'by', value => typeof value === 'string')
        || !optional(event, 'ownerMsg', value => typeof value === 'string')) invalidRow();
      if (event.e === 'capture') {
        if (captured.has(event.id) || !optional(event, 'msgId', value => typeof value === 'string')
          || !optional(event, 'topics', strings)) invalidRow();
        captured.add(event.id);
        capturedOrder.push(event.id);
      } else if (itemEvent && !captured.has(event.id)) invalidRow();
      if (event.e === 'status' && (!optional(event, 'note', value => typeof value === 'string')
        || !optional(event, 'evidence', value => typeof value === 'string') || !optional(event, 'open', strings)
        || !optional(event, 'testing', value => value && typeof value === 'object' && !Array.isArray(value)
          && nonempty(value.link) && nonempty(value.tryText)))) invalidRow();
      if (event.e === 'assign' && (!nonempty(event.pane) || !optional(event, 'delivery', nonempty))) invalidRow();
      if (event.e === 'topic' && (!strings(event.topics) || !optional(event, 'replace', value => typeof value === 'boolean'))) invalidRow();
      if (event.e === 'testing-handoff' && (!nonempty(event.link) || !nonempty(event.tryText))) invalidRow();
      if (event.e === 'reverify' && (!nonempty(event.evidence) || !optional(event, 'forId', value => /^R-\d+$/.test(value)))) invalidRow();
      if (event.e === 'unfinished-stop' && !['pane', 'session', 'key', 'assignmentDigest', 'dispositionDigest', 'disposition'].every(key => nonempty(event[key]))) invalidRow();
      if (['topic-meta', 'topic-alias'].includes(event.e) && !nonempty(event.topic)) invalidRow();
      if (event.e === 'topic-meta' && !optional(event, 'visual', value => typeof value === 'boolean')) invalidRow();
      if (event.e === 'topic-alias' && !strings(event.aliases)) invalidRow();
      if (event.e === 'escalated' && (!nonempty(event.source) || !nonempty(event.reason))) invalidRow();
      events.push(event);
    }
    return { ledger: foldRequirementsEvents(events), sha256: createHash('sha256').update(bytes).digest('hex'),
      quarantine: { requestIds: capturedOrder.slice(0, quarantineThrough), events: quarantineEvents } };
  } finally { fs.closeSync(fd); }
}

/** Host-only writer: the HTTP layer resolves the host-issued caller; no client path or events are accepted. */
export function handleBotRequirementsCommand({ caller, body, bots }) {
  let bot;
  try { bot = caller?.botId && bots.read(caller.botId); } catch { return denied(); }
  if (!bot || !caller.generationId || !caller.issuingTurnId || bot.generationId !== caller.generationId
    || bot.inflight?.issuingTurnId !== caller.issuingTurnId) return denied();
  if (!body || Object.keys(body).length !== 1 || !Array.isArray(body.args)
    || body.args.length > 20 || body.args.some(a => typeof a !== 'string' || a.length > 12000)) return invalid();
  const [status, id, ...tail] = body.args;
  if (!['answered', 'partial', 'waiting', 'ready', 'done', 'dropped', 'context', 'topic', 'show'].includes(status)) return unsupported(status);
  const ids = status === 'topic' ? id?.split(',') : [id];
  if (!ids?.length || ids.some(value => normId(value) !== value)) return invalid();
  if (bot.inflight?.coordination && (!caller.coordinationScope
    || JSON.stringify(caller.coordinationScope) !== JSON.stringify(bot.inflight.coordinationScope)
    || ids.some(value => !caller.coordinationScope.requestIds.includes(value)))) return denied();
  if (bot.inflight?.workflowScope || caller.workflowScope) {
    try {
      if (!workflowScopeCurrent({id:caller.botId,provider:caller.provider,generationId:caller.generationId,
        issuingTurnId:caller.issuingTurnId,workflowScope:caller.workflowScope,sessionId:caller.sessionId},bot,readBotCallerMessages(caller.botFolder))
        || ids.some(value=>!caller.workflowScope.requestIds.includes(value))) return denied();
    } catch { return denied(); }
  }
  const flags = {}, words = [];
  for (let i = 0; i < tail.length; i++) {
    const arg = tail[i];
    if (arg.startsWith('--')) {
      if (status === 'topic') return unsupported(`topic ${arg}`);
      if (!['--open', '--evidence', '--note', '--try', '--expected', '--artifact', '--test-kind'].includes(arg) || flags[arg] !== undefined
        || typeof tail[i + 1] !== 'string' || tail[i + 1].startsWith('--')) return invalid();
      flags[arg] = tail[++i];
    } else words.push(arg);
  }
  if (status === 'show' && tail.length) return invalid();
  const note = words.join(' ').trim() || flags['--note'] || '';
  const open = normalizeRequirementOpenParts(flags['--open']?.split(/\s*;\s*/) || []);
  const evidence = flags['--evidence'] || '';
  const advisoryFile = typeof bots.folder === 'function' ? path.join(bots.folder(caller.botId), '.requirements-write-advisory.json') : null;
  let writeStarted = false;
  try {
    const dir = bots.reqDir();
    const snapshot = loadStrictRequirementsSnapshot(dir), current = admitSnapshot(snapshot, ids).items;
    if (ids.some(value => current.get(value)?.source !== `bot:${caller.botId}`)) return denied();
    const item = current.get(id);
    const readback = it => ({ id: it.id, source: it.source, status: it.status, note: it.note, open: it.open,
      evidence: it.evidence, topics: it.topics, testing: it.testing || null, statusRecordedAt: it.statusRecordedAt ?? null });
    if (status === 'topic') {
      if (words.length !== 1 || !slug(words[0])) return invalid();
      const topic = slug(words[0]);
      const fresh = ids.filter(value => !current.get(value).topics.includes(topic));
      if (fresh.length) { writeStarted = true; record(fresh.map(value => ({ e: 'topic', id: value, topics: [topic] })), { dir, expectedLedgerSha256: snapshot.sha256, fsync: true }); }
      const after = loadStrictRequirementsLedger(dir, { requestedIds: ids }).items;
      if (ids.some(value => !after.get(value)?.topics.includes(topic))) throw Error('Canonical topic readback did not match.');
      return reply(200, { ok: true, message: `${ids.join(', ')} now on topic ${topic}.`, items: ids.map(value => readback(after.get(value))), duplicate: !fresh.length });
    }
    if (status === 'show') return reply(200, { ok: true, message: `${id} [${item.status}]`, item: readback(item) });
    const result = markItem({ status, id, note, open, evidence, by: `bot:${caller.botId}`,
      tryText: flags['--try'] || '', expected: flags['--expected'] || '', artifact: flags['--artifact'] || '',
      testKind: flags['--test-kind'] || 'experience' }, { dir });
    if (result.error) return reply(400, { ok: false, code: 'requirements_mark_invalid', message: result.error });
    const same = item.status === status && item.note === note && JSON.stringify(item.open || []) === JSON.stringify(open)
      && (!evidence || item.evidence?.some(e => e.what === evidence))
      && (!flags['--artifact'] || (item.testing?.artifact === flags['--artifact'] && item.testing?.tryText === flags['--try']
        && item.testing?.expected === flags['--expected'] && item.testing?.kind === (flags['--test-kind'] || 'experience')));
    if (!same) { writeStarted = true; record(result.events, { dir, expectedLedgerSha256: snapshot.sha256, fsync: true }); }
    const after = loadStrictRequirementsLedger(dir, { requestedIds: ids }).items.get(id);
    if (after?.status !== status || after.note !== note
      || (status === 'partial' && JSON.stringify(after.open) !== JSON.stringify(open))
      || (evidence && !after.evidence?.some(e => e.what === evidence))) throw Error('Canonical readback did not match the requested mark.');
    if (advisoryFile) {
      try {
        const previous = JSON.parse(fs.readFileSync(advisoryFile, 'utf8'));
        if (previous.turnId === caller.issuingTurnId && previous.generationId === caller.generationId) {
          const ids = previous.ids.filter(failedId => failedId !== id);
          if (ids.length) writeRequirementsAdvisory(advisoryFile, { ...previous, ids });
          else fs.unlinkSync(advisoryFile);
        }
      } catch {}
    }
    return reply(200, { ok: true, message: `Marked ${id} ${status}.`, item: readback(after), duplicate: same });
  } catch (error) {
    if (error.code === 'requirements_scope_missing') return denied();
    if (error.code === 'requirements_authority_quarantined') return reply(409, { ok: false, code: error.code,
      outcome: writeStarted ? 'unconfirmed' : 'not_written', operation: 'canonical_request_mark',
      message: `Historical request authority requires a reviewed reconciliation. ${writeStarted ? 'This command outcome is unconfirmed; read the exact item.' : 'No request changed by this command.'} Do not retry automatically.` });
    if (error.code === 'requirements_ledger_changed') return reply(409, { ok: false, code: 'requirements_ledger_changed', outcome: 'not_written',
      operation: 'canonical_request_mark', message: 'The request changed before this command was saved. No request changed by this command. Read the exact item with termfleet-asks show; do not retry automatically.' });
    const outcome = !writeStarted || (error.syscall === 'mkdir' && error.path === path.join(bots.reqDir(), '.lock')) ? 'not_written' : 'unconfirmed';
    if (advisoryFile) {
      try {
        // Repeated failed commands in this same turn do not reset the once-only notice.
        let previous; try { previous = JSON.parse(fs.readFileSync(advisoryFile, 'utf8')); } catch {}
        writeRequirementsAdvisory(advisoryFile, { botId: caller.botId, generationId: caller.generationId,
          turnId: caller.issuingTurnId, code: 'requirements_write_unavailable', outcome, id,
          ids: [...new Set([...(previous?.turnId === caller.issuingTurnId && previous?.generationId === caller.generationId ? previous.ids || [previous.id] : []), id])].slice(-100),
          reported: previous?.turnId === caller.issuingTurnId && previous?.reported === true });
      } catch {} // Failure to retain an advisory never manufactures completion.
    }
    const storageCode = ['EROFS', 'EACCES', 'EPERM', 'ENOSPC', 'ENOTDIR', 'EIO', 'EBUSY', 'ENOENT', 'requirements_ledger_invalid'].includes(error.code) ? error.code : 'requirements_storage_error';
    return reply(503, { ok: false, code: 'requirements_write_unavailable', storageCode, outcome, operation: 'canonical_request_mark',
      message: `${outcome === 'not_written' ? 'Request status was not saved' : 'The request command outcome is unconfirmed'} (requirements_write_unavailable). Retain the delivered answer and read the exact item with termfleet-asks show. Do not retry this command automatically; report the storage blocker.` });
  }
}
