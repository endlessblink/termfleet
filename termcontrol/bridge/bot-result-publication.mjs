import { briefStamp } from './bot-run.mjs';
import { parseQuestion, findMedia, needsLink, NOTHING_NEW } from './bot-questions.mjs';
import { isAuthError, formatAuthError } from './bot-run.mjs';
import { parseChecklist } from './bot-checklist.mjs';
import { matchReplyProse, mapReplyProse, dropWaitingLine, replyProblem, questionLanguageProblem, takeDoneBlock } from './reply-contract.mjs';
import { testingHandoffProblem, readyThisTurn, saveTestingHandoff } from './bot-testing.mjs';
import { loadLedger as loadRequirements, messageProblem } from './requirements.mjs';
import { workOrdersOn, takeDoneWhen, takeMet, applyMet, takeOrderDone, canClose, reportRow } from './work-order.mjs';
import { recordMissingBlock } from './prompt-record.mjs';
import { takeReportBlock } from './task-check.mjs';
import { takeCommitmentTags } from './commitments.mjs';
import { takeAskRewrite, askRewritePatch } from './ask-rewrite.mjs';
import { chatStore } from './chat-store.mjs';
import { accessDeadEnd, takeAccessBlocks, validAccessPath, accessQuestion } from './folder-access.mjs';
import { languageOf } from './reply-language.mjs';
import { filterRepairCompletions } from '../../scripts/lib/reliability-intake.mjs';
import { appendExecutionReply, prepareExecutionPublication, finishExecutionPublication, queueExecutionNotice } from './engine-execution.mjs';

export const ownWords = (messages) => (messages || []).findLast((m) => m?.role === 'operator' && (m.origin === 'owner' || m.origin == null))?.text || '';
const heldCardNote = (q) => `[Event, not from Noam] Your question card "${String(q.text).slice(0, 300)}" was NOT shown to Noam: it asks him to choose between things he cannot see. Send the same card again now, with a line \`link: <web address or full file path>\` under the question for the page that shows all the answers, and \`- <answer> | <link>\` for each answer that has its own preview. Do not repeat the rest of your message. If there truly is nothing to look at, send the card again unchanged and it will be shown.]`;
export const JUDGEMENT_CHECKS = new Set(['claim', 'ready', 'promise', 'wait', 'long']);

/** The shared final reply checks and publication path for live and recovered turns. */
export function publishTurnResult({ id, result, texts, eventIds = [], echo = [], cause, tookOrigin, issuingQuestionSlot, execution = null }) {
      let bot = this.read(id);
      if (!bot) return;
      if (!eventIds.length && !execution) delete bot.inflight;
      else if (bot.inflight) bot.inflight.phase = 'publishing';
      this.write(bot);
      if (bot && !result.error) {
        if ((bot.active || bot.provider) === 'claude') bot.sessions.claude = { ...bot.sessions.claude, started: true };
        else if (bot.sessions?.codex) bot.codexBrief = { session: bot.sessions.codex, stamp: briefStamp(bot) };
        delete bot.handover;   // the new conversation has it now
        this.write(bot);
      }
      // A [question] block becomes a card the chat can answer with one tap.
      // A [checklist] block becomes a list he can tick, note and send back.
      const asked = result.error ? null : parseQuestion(result.text || '');
      const listed = asked ? parseChecklist(asked.text) : null;
      if (listed) asked.text = listed.text;
      // The review Noam asked for from the panel: ids it keeps stay open, everything else it was shown is cleared (R-21477).
      const sorting = bot && asked && !result.error ? this.pendingSort?.get(id) : null;
      if (sorting) {
        const m = matchReplyProse(asked.text, /\[keep:([^\]]*)\]/i);
        if (m) {
          this.pendingSort.delete(id);
          asked.text = (asked.text.slice(0, m.index) + ' ' + asked.text.slice(m.index + m[0].length)).trim();
          const kept = [...new Set((m[1].match(/R-\d+/g) || []).filter((x) => sorting.includes(x)))];
          try { this.sortApplied?.(id, kept, sorting); } catch (error) { console.error('[sort]', error.message); }
        }
      }
      // "Nothing new" about messages it already answered: no second reply.
      const nothingNew = Boolean(asked && !asked.question && !listed?.checklist && new RegExp(`^\\W*${NOTHING_NEW}\\W*$`).test(asked.text || ''));
      if (asked) asked.text = mapReplyProse(asked.text, text => text.replace(new RegExp(`\\s*\\b${NOTHING_NEW}\\b\\s*`, 'g'), ' ')).trim();
      // A card asking him to choose between looks/designs/pages with no link (Noam 2026-10-24:
      // "שתמיד יהיה לינק עם אופציות"): held back once, and the bot adds the link first.
      let held = false;
      if (bot && asked?.question) {
        const fresh = this.read(id);
        if (fresh && needsLink(asked.question)) {
          held = this.holdForCorrection(id, { draft: result.text, reason: 'The question asks you to compare results without links to open them.', stage: 'question-links', instruction: heldCardNote(asked.question), turnId: issuingQuestionSlot?.turnId });
          asked.question = null;
        }
        if (fresh?.heldQuestion) { delete fresh.heldQuestion; this.write(fresh); }
      }
      // Providers that do not run Stop hooks still cannot publish an unchecked fix report.
      if (asked && !held && !result.error && !result.stopped) {
        const since = this.running.get(id)?.startedAt || this.now() - 30 * 60_000;
        const requestIds = new Set(this.running.get(id)?.requestIds || []);
        const markedReady = readyThisTurn([...loadRequirements({ dir: this.reqDir() }).items.values()], id, since).some(item => requestIds.has(item.id));
        const problem = testingHandoffProblem(asked.text, { botId: id, since, markedReady, requestText: texts.join('\n\n') });
        // TF-217 part 4: a held report about a helper's result keeps that result owed; the correction reports it, once (no Retry move).
        if (problem) held = this.holdForCorrection(id, { draft: result.text, reason: problem, stage: 'testing-handoff', instruction: `[Testing handoff blocked] ${problem} Correct the reply now. The unchecked report was not shown to Noam.`, turnId: issuingQuestionSlot?.turnId });
        else saveTestingHandoff(asked.text, id, since, { dir: this.reqDir() });
        const fresh = this.read(id);
        if (fresh?.heldTestingHandoff) { delete fresh.heldTestingHandoff; this.write(fresh); }
      }
      // A turn that ends with nothing to read (only actions) is asked once for a closing reply; nothing shows until it answers (R-21475).
      if (bot && asked && !held && !nothingNew && !result.error && !result.stopped && !eventIds.length && !asked.question && !listed?.checklist && !String(asked.text || '').trim() && !findMedia('').media.length) {
        // A second empty reply shows the bridge's own facts of the turn instead (below).
        const second = this.holdForCorrection(id, { draft: '', reason: 'The turn ended without a written reply.', stage: 'closing-reply', second: 'show', turnId: issuingQuestionSlot?.turnId,
          instruction: '[Closing reply needed] Your last turn ended without any written reply. Write the closing reply to Noam now: what you did, what is still running or waiting, and what happens next. Do not repeat the work.' });
        if (second !== 'second') held = second;
        const fresh = this.read(id);
        if (fresh?.heldEmptyReply) { delete fresh.heldEmptyReply; this.write(fresh); }
      } else if (bot && asked && String(asked.text || '').trim()) {
        const fresh = this.read(id);
        if (fresh?.heldEmptyReply) { delete fresh.heldEmptyReply; this.write(fresh); }
      }
      // Work Order: the bot's done-when block becomes a one-tap read-back; [order-done] closes a confirmed order (R-21850..54).
      if (workOrdersOn(bot) && asked && !result.error && !result.stopped) {
        const fresh = this.read(id);
        const order = fresh?.workOrder;
        const asking = this.running.get(id)?.workOrderAsking;
        if (asking) {
          const got = takeDoneWhen(asked.text);
          if (!got.checks.length) recordMissingBlock(this.folder(id), { turnId: this.running.get(id)?.turnId });
          if (got.checks.length && fresh) {
            // The order never blocks the work: the system confirms it, shows the checks as one plain row, and the work goes on (Noam 2 Nov).
            fresh.workOrder = { ...asking, state: 'confirmed', auto: true, confirmedAt: this.now(), checks: got.checks.map((text) => ({ text, met: false })) };
            this.write(fresh);
            asked.text = got.text;
            try { this.append(id, { role: 'event', system: 'order', text: `Done when · ${got.checks.join(' · ')}` }); } catch { /* the order itself is saved */ }
          }
        } else if (order?.state === 'confirmed') {
          const marked = takeMet(asked.text);
          let next = marked.met.length ? applyMet(order, marked.met) : order;
          asked.text = marked.text;
          const closed = takeOrderDone(asked.text);
          asked.text = closed.text;
          // Only the checks close an order: [order-done] with an open check is ignored (design item 6).
          if (closed.done && canClose(next)) next = { ...next, state: 'done', doneAt: this.now() };
          if (next !== order) { fresh.workOrder = next; this.write(fresh); }
          // The system shows where the checks stand after every reply, once per change; the bot's memory is not involved (S2.23).
          if (next.state === 'confirmed' || next !== order) { const row = reportRow(next); const lastRow = this.messages(id).findLast((m) => m.system === 'order'); if (lastRow?.text !== row) { try { this.append(id, { role: 'event', system: 'order', text: row }); } catch { /* the order itself is saved */ } } }
        }
      }
      // Requests the bot says it finished and checked end the reply with [done: R-..]; the line leaves the chat and the system closes exactly those (R-21650).
      let finishedIds = [];
      if (bot && asked && !result.error && !result.stopped && String(asked.text || '').trim()) {
        const taken = takeDoneBlock(asked.text);
        if (taken.ids.length) { finishedIds = taken.ids; asked.text = taken.text; }
      }
      // The bot's own check of a finished agent task ends the reply with [checked: ..]; the line leaves the chat and is stored on that task (approved chat design, 17 Nov).
      let taskChecks = null, commitClose = null;
      if (bot && asked && !result.error && !result.stopped && String(asked.text || '').trim()) {
        // R-35010: the report lines (found / missing / next, or an older [checked:]) leave the reply and are stored on the task.
        const reported = takeReportBlock(asked.text);
        if (reported.report) { taskChecks = reported.report; asked.text = reported.text; }
        // E-25: [kept: ..] and [dropped: ..] close the commitment this turn answers for; they leave the reply too.
        const closing = takeCommitmentTags(asked.text);
        if (closing.kept || closing.dropped) { commitClose = closing; asked.text = closing.text; }
        // R-35009: a terminal question rewritten for Noam: the block leaves the reply and the rewrite is stored on that question.
        const rewritten = takeAskRewrite(asked.text);
        if (rewritten.rewrites.length) {
          asked.text = rewritten.text;
          for (const rw of rewritten.rewrites) {
            const fit = askRewritePatch(this.messages(id), rw);
            if (fit) try { this.withChatMutation(id, () => chatStore(this.folder(id)).replace(fit.id, (card) => ({ ...card, ...fit.patch }))); } catch { /* the card keeps "show as written" */ }
          }
        }
      }
      // The reply contract (his language, labels included, four short lines): a reply that breaks it is rewritten once before it shows (R-21602, R-21626).
      // S2.92: a reply that can only end in a dead Allow (a protected folder, or a home-made Allow card) is rewritten too, card or not.
      const accessProblem = (bot && asked && !result.error && !result.stopped ? accessDeadEnd({ text: asked.text, question: asked.question }) : null)
        // S2.96: a question card in the wrong language is rewritten too (the contract below never saw replies that carry a card).
        || (bot && asked?.question && !result.error && !result.stopped ? questionLanguageProblem(ownWords(this.messages(id)), asked.question) : null);
      let failedCheck = null;
      // S1.7: every reply is checked before it shows, result and card replies too, and the four claim checks (a promised hand-off, "ready",
      // "waiting for you", "fixed") with them. A reply that fails is held, never shown; one correction answers for it (holdForCorrection).
      if (bot && asked && !held && !result.error && !result.stopped && !listed?.checklist && String(asked.text || '').trim()) {
        const liveIds = (() => { try { return this.liveNow(); } catch { return null; } })();
        const running = this.helpers(id).filter((h) => !h.ended && h.paneId && (!liveIds || liveIds.has(h.paneId))).length + (this.queues.get(id)?.length || 0);
        // E-25, no blind spot (manager, 28 Nov): a reply that reports something not done and declares no next step is refused like the
        // contract's other failures, so a forgotten [next: ..] can never leave a not-done thing with nothing stored.
        const nextMissing = taskChecks?.missing?.length && !taskChecks.next ? { kind: 'next', instruction: 'Your reply lists something not done ([missing: ..]) but declares no next step. Write the reply again with exactly one [next: <one short sentence in his language>] saying what happens next; the system keeps it open until you close it.' } : null;
        const problem = accessProblem || nextMissing || replyProblem(ownWords(this.messages(id)), asked.text, { running })
          || this.replyClaimProblem(id, asked.text, { question: asked.question, startedAt: this.running.get(id)?.startedAt || 0, media: findMedia(asked.text).media.length });
        if (problem) {
          // Hard checks (internal words, dead Allow, language, ids, access, empty …): a second failure is never shown, Retry. Judgement
          // checks (claim, ready, promise, wait, long): the second failure shows the correction once, the failed check stored on it.
          const outcome = this.holdForCorrection(id, { draft: result.text, reason: problem.instruction, stage: `reply-${problem.kind}`, instruction: problem.instruction, turnId: issuingQuestionSlot?.turnId, second: JUDGEMENT_CHECKS.has(problem.kind) ? 'show' : 'block' });
          if (outcome === 'second') failedCheck = problem.kind;
          else { held = outcome; asked.text = ''; delete asked.question; }
        }
        const fresh = this.read(id);
        if (fresh?.heldLanguage) { delete fresh.heldLanguage; this.write(fresh); }
      }
      // A bot that needs another folder asks with [access: /folder]; the reply turns into an Allow / Not now card (R-21773).
      if (bot && asked && !result.error && !result.stopped && !asked.question && String(asked.text || '').trim()) {
        const taken = takeAccessBlocks(asked.text);
        if (taken.paths.length) {
          asked.text = taken.text;
          const hebrew = languageOf(ownWords(this.messages(id))) === 'he';
          const folders = [...new Set(taken.paths.map((folder) => validAccessPath(folder)).filter((folder) => folder && !(bot.extraRoots || []).includes(folder)))];
          // A folder that can never be opened (the rewrite above did not remove it) is said plainly, never left as a raw line or a silent nothing.
          const refused = taken.paths.filter((folder) => !validAccessPath(folder));
          if (refused.length) asked.text = `${asked.text}\n\n${hebrew ? `אי אפשר לתת גישה מהצ׳אט לתיקייה מוגנת: ${refused.join(', ')}.` : `Access from the chat is not possible for a protected folder: ${refused.join(', ')}.`}`.trim();
          if (folders.length) {
            const fresh = this.read(id);
            if (fresh) { fresh.pendingAccess = { path: folders[0], paths: folders, at: this.now() }; this.write(fresh); }
            // Parse the system-generated folder-access card in isolation so unrelated URLs in `asked.text` are never attached as `question.link`.
            const card = parseQuestion(accessQuestion(bot.name, folders, hebrew));
            asked.question = card.question;
          }
        }
      }
      // S2.99 decision 5: with a question card in the reply, the card is the whole signal; a closing 'Waiting for Noam' line is dropped.
      if (asked?.question && asked.text) asked.text = dropWaitingLine(asked.text);
      if (finishedIds.length && !held) {
        const completion = filterRepairCompletions(finishedIds, { repo: bot.cwd });
        if (completion.unverified.length) {
          // Retain the unsupported draft; publish a factual status without launching a correction loop.
          this.holdReply(id, { draft: asked.text, reason: 'Repair completion evidence is incomplete.', stage: 'repair-unverified', turnId: issuingQuestionSlot?.turnId });
          asked.text = 'Repair completion remains unverified; the affected requests are still open.';
          this.append(id, { role: 'event', system: 'repair-unverified', text: 'Repair completion evidence is incomplete; the request remains open.', requestIds: completion.unverified.map(item => item.id) });
        }
        if (completion.allowed.length) { try { this.requestsClosed?.(id, completion.allowed); } catch (error) { console.error('[done]', error.message); } }
      }
      // Pictures, GIFs and videos it made show right in the chat (Noam 2026-10-24).
      const shown = asked && !result.error ? findMedia(asked.text) : { media: [] };
      if (shown.media.length) asked.text = shown.text;
      // S1.7, one reader: a reply shows when an entry the turn took still owes one, or when the turn itself produced something new
      // (a question card, a list, a picture, a finished request, a helper started or sent work). Otherwise it is kept in the record.
      const answered = this.running.get(id)?.startedAt;
      const producedNew = Boolean(asked?.question || listed?.checklist || shown.media.length || finishedIds.length
        || this.handOffs.all(id).some((e) => Number(e.at) >= (answered || Infinity) && e.state !== 'refused'));
      const silent = !result.error && !result.stopped && !shown.media.length && (nothingNew || Boolean(held) || (!this.queues.owed(id) && !producedNew));
      if (silent && !held && asked?.text) this.queues.keepUnshown(id, asked.text, nothingNew ? 'nothing new' : 'owed no reply and nothing new');
      if (bot && nothingNew && !result.error && !result.stopped) this.handOffs.reported(id, this.messages(id).findLast((m) => m.role === 'bot' && !m.side)?.id); // it says he has heard it
      const tail = { id, result, texts, eventIds, echo, cause, tookOrigin, asked, listed, silent, held, taskChecks, commitClose, answered };
      if (execution) prepareExecutionPublication(this, id, execution, tail);
      const authErrorText = bot && result.error && isAuthError(result.error)
        ? formatAuthError(bot.active || bot.provider, this.isHebrewChat(id))
        : null;
      if (bot && result.stopped) this.append(id, { role: 'note', text: 'You stopped this reply. Ask again any time.', answered: answered || Date.now() });
      else if (bot && !silent) appendExecutionReply(this, id, execution, issuingQuestionSlot, result.error ? { role: 'error', text: authErrorText || result.error, ...(result.kept || authErrorText ? { kept: true } : {}), ...(answered ? { answered } : {}) } : { role: 'bot', ...(answered ? { answered } : {}), text: asked.text || (asked.question || listed.checklist || shown.media.length ? '' : this.turnFacts(id)), ...(asked.question ? { question: asked.question } : {}), ...(listed.checklist ? { checklist: listed.checklist } : {}), ...(shown.media.length ? { media: shown.media } : {}), ...(failedCheck ? { failedCheck } : {}) });
       // Guard: check for hollow messages and poor structure
       if (bot && !silent && !result.error && asked.text) {
         const msg = asked.text;
         const hollow = messageProblem(msg);
         if (hollow) {
           console.error(`[${bot.name}] Hollow message: ${hollow}`);
         }
         // The promise, ready, wait and claim checks run before the reply shows (replyClaimProblem), never after it.
       }
      if (execution) finishExecutionPublication(this, id, execution);
      else completeTurnPublication.call(this, tail);
      return { held, silent };
}

/** Resume publication bookkeeping without rerunning the provider or reply transforms. */
export function completeTurnPublication({ id, result, texts, eventIds, echo, cause, tookOrigin, asked, listed, silent, held, taskChecks, commitClose, answered, execution = null }) {
      const bot = this.read(id);
      // Tagged elsewhere: the same answer also shows there, under this bot's name.
      if (bot && echo.length && !result.stopped && !silent) {
        this.postEcho(id, echo, result.error ? { role: 'error', text: result.error } : { role: 'bot', text: [asked.text, asked.question ? [asked.question.text, asked.question.link && /^https?:/.test(asked.question.link) ? `Open to compare: ${asked.question.link}` : ''].filter(Boolean).join('\n') : '', listed?.checklist ? `${listed.checklist.title || 'A list for you'} (tick it in my own chat):\n${listed.checklist.rows.map((r) => `- ${r.label}`).join('\n')}` : ''].filter(Boolean).join('\n\n') || 'Done, with nothing to add.' });
      }
      const [echoKind, echoAt] = (echo[0] || '').split(':');
      if (bot && bot.notify !== false && !result.stopped && !silent) {
        queueExecutionNotice(this, id, execution, { title: result.error ? `${bot.name} could not answer` : bot.name, body: String(result.error || (asked?.question ? asked.question.text : listed?.checklist ? `${listed.checklist.title || 'A list for you'} (${listed.checklist.rows.length} rows to tick)` : result.text) || '').replace(/\s+/g, ' ').slice(0, 200), url: echoAt ? `/#${echoKind}:${echoAt}` : `/#bot:${id}`, ...(asked?.question && !result.error ? { ask: true } : {}) });
      }
      if (bot && asked && !result.error && !result.stopped) { try { this.keepCommitments(id, { publication: execution ? { key: execution.publicationKey, wakeNumber: execution.publication.wakeNumber } : null, cause, texts, report: taskChecks, closing: commitClose, eventIds, asked, answered, tookOrigin }); } catch (error) { if (execution) throw error; console.error('[commitments]', error.message); } }
      // Mid-turn messages the turn ended before taking: they start the next turn (R-7173).
      this.queueLeftSteer(id);
      const completedEventIds = this.read(id)?.inflight?.eventIds || eventIds;
      if (eventIds.length) {
        this.finishHelperTurn(id, completedEventIds, this.helperContinuationDecisions(id, completedEventIds, asked?.question), taskChecks);
      }
      this.refreshHelperContinuations(id, completedEventIds);
}
