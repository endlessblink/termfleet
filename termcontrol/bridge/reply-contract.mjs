// Noam 2026-11-01 (R-21626): "still too long, not structured, mixes english and hebrew for no reason".
// One reply contract for every bot reply: his language (labels too), short, and no cockpit lines. Pure.
import { languageOf, replyLanguageProblem } from './reply-language.mjs';
import { replyParts } from '../app/reply-content.mjs';
export { replyParts, replyProse, mapReplyProse, matchReplyProse } from '../app/reply-content.mjs';

const MAX_WORDS = 90;
const MAX_WORDS_DETAILED = 450;
const DETAILED_REQUEST = /\b(?:review|audit|critique|scan|explain|detail|summarize|summary|analyze|analysis|overview|walkthrough|architecture|what works|what is missing)\b|ביקורת|סקירה|תסרוק|סריקה|תלמד|הסבר|תסביר|תפרט|פירוט|סיכום|איפה\s+(?:הוא|זה|הפרויקט)\s+עומד|מה\s+עובד|מה\s+חסר|מה\s+לשפר|ניתוח/iu;

export function requestsDetailedAnswer(text) {
  return DETAILED_REQUEST.test(String(text || ''));
}
// The system reports progress itself; a promised check time is a promise with no timer behind it (R-21942).
const CHECK_TIME_PROMISE = /(?:(?:schedul\w*|set)\s+(?:another |a |the next |one more )?(?:next )?(?:follow-?up |status )?(?:check|reminder|follow-?up)[^.\n]{0,24}(?:\d{1,2}:\d{2}|\bin \d+)|another (?:check|reminder|follow-?up)[^.\n]{0,24}schedul\w*[^.\n]{0,16}(?:\d{1,2}:\d{2}|\bin \d+)|(?:next )?(?:follow-?up )?check (?:scheduled )?(?:for|at) \**\d{1,2}:\d{2}|scheduled check|next check (?:is )?(?:at|in)|check (?:back |again )?(?:at \d|in \d+)|i(?:'|’)ll (?:report|check|update) (?:you )?(?:at \d|in \d+ ?min)|בדיקה (?:מתוזמנת|הבאה)|אבדוק שוב ב)/i;
// A claim that work is in progress must match a real running process (R-21911/12): the panel and the words agree, or it is a failure.
const PROGRESS_CLAIM = /(?:remains? in progress|still in progress|is in progress|still running|keeps? running|i(?:'|’)ll report when|i will report when|scheduled check|waiting on the (?:helper|agent)|ממשיך לרוץ|עדיין רץ|אדווח כש)/i;
// A blocked step that is mentioned while the old way carries on is a silent failure: it must stop and ask (R-21882..86).
const BLOCKED = /(?:was blocked|is blocked|got blocked|blocked because|was denied|permission (?:denied|is needed)|could not (?:install|download|write|create)|couldn't (?:install|download|write|create)|not installed|נחסם|לא הותקן|אין הרשאה)/i;
const CARRIES_ON = /(?:meanwhile|in the meantime|can continue|continues?|still running|keeps? running|current scan|old way|בינתיים|ממשיך|ממשיכה|עדיין רץ)/i;
// A prompt Noam is meant to paste elsewhere (outside research, another AI) must be one fenced block he can copy (R-21817).
const PASTE_PROMPT = /(?:research prompt|prompt (?:for|to) (?:use|paste|research|give)|prompt you can (?:use|paste)|פרומפט)/i;
// A reply that only announces that a result exists ("the review has returned") without giving it is not a report.
const ANNOUNCES = /(?:has returned|have returned|is ready|are ready|results? (?:is|are) in|has finished|have finished|is done|are done|completed|חזר[הו]?(?![\u0590-\u05FF])|הסתיימ[הו]|מוכן[הים]?(?![\u0590-\u05FF])|הושלמ[הו])/i;
// Talk about something still to come ("I will tell you when it is ready") is a promise, not a missing result.
const PENDING = /\b(?:will|when|once|until|still running|not yet|about \d+ min)\b|עוד לא|כשיהיה|אעדכן/i;
const HAS_CONTENT = /(?:\d|https?:\/\/|^\s*(?:[-*•]|\d+[.)])\s)/m;
// Sending Noam to open or click things in terminals is the bot's job or a question card, never a reply (R-21728).
const MANUAL_ERRAND = /(?:\b(?:open|go to|click|tap|press|switch to)\b[^.\n]{0,40}\b(?:terminal|sessions?|pane|tab|map)\b|(?:תפתח|תפתחי|פתח|תלחץ|לחץ|היכנס|היכנסי)[^.\n]{0,30}(?:מסוף|טרמינל|Sessions|לשונית))/i;
// Talk about saving, tracking or the ledger failing is plumbing the bot handles itself, never news for Noam.
// R-25939/R-25941 (Noam 9 Nov): a reply told him "press Allow ... manual_action_required" when no Allow button existed anywhere, and showed an internal status code.
// The only real Allow is the folder card made from an [access: /folder] line, so any other "click Allow" is a dead end.
const DEAD_ALLOW = /(?:\b(?:click|tap|press)\b[^.\n]{0,20}\b(?:Allow|Approve)\b|(?:תלחץ|לחץ|לחצי)[^.\n]{0,20}(?:Allow|אפשר|אשר))/i;
const STATUS_CODE = /\b[a-z]{2,}(?:_[a-z]{2,}){1,4}\b/;
// A line that is nothing but a status token (in_progress, needs_approval) is machine output, never a sentence for Noam (R-25975).
const STATUS_LINE = /^[ \t]*[a-z]{2,}(?:_[a-z]{2,}){1,4}[ \t]*$/gm;
// pc-helper 10 Nov 08:33: "**Next steps — manual_action_required:** confirm ..." reached the chat, because a reply that reports a helper's
// result is not sent back for a rewrite. The helpers' own status vocabulary is machine output wherever it sits in a sentence:
// the word goes, with the dash, brackets, backticks or colon that only held it in place.
const STATUS_WORD = /[ \t]*(?:[—–-][ \t]*)?[`(\[]?\b(?:manual_action_required|action_required|needs_approval|needs_input|in_progress|not_started|waiting_for_user|blocked_on_user|dispatch_unverified|completed_with_errors)\b[`)\]]?(?:[ \t]*:(?=\*\*|[ \t]|$))?/g;
// 10 Nov (Noam, by button: never): Food-Fight wrote that its requests tool showed no request to close so the mark stayed unverified.
const PLUMBING_TALK = /(?:tracking system|request (?:list|ledger)|could(?: not|n't) (?:be )?(?:save|record)|write (?:fault|error)|מערכת המעקב|תקלה בכתיבה|רישום[^.\n]{0,40}נכשל|נכשל[^.\n]{0,30}רישום|לא נשמר)|כלי הבקשות|רשימת הבקשות|הסימון נשאר|נשאר לא מאומת|לא ניתן לסמן|\brequests? tool\b|\bthe mark(?:ing)? (?:stays|remains)\b/iu;
// Terminal ids, hashes and uuids are plumbing: Noam never needs them in a reply.
const PLUMBING_ID = /\b(?:[0-9a-f]{8}-[0-9a-f]{3,}[0-9a-f-]*|[0-9a-f]{8,}|terminal-[0-9a-f-]{8,})\b/i;
const ENGLISH_LABEL = /(?:^|[\s(])(?:Goal|Task|Try|Next|Done|Note|Status)\s*:/;
const COCKPIT = /[ \t]*\b(?:Goal|Task)\s*:[^\r\n]*/g;
const PROMPT_REQUEST = /\b(?:print|paste|show|give|write|send|provide|generate|create|copy)\b[^.!?\n]{0,100}\bprompt\b|(?:תכתוב|כתוב|תדפיס|הדפס|תן|תני|תשלח|שלח|תציג|הצג|תכין|הכן)[^.!?\n]{0,80}פרומפט/iu;
const words = (t) => String(t || '').replace(/https?:\/\/\S+/g, ' ').trim().split(/\s+/).filter(Boolean).length;

// S2.97 (Noam R-26066..R-26068, R-26153): helper/bot reports must use everyday words, never internal verification jargon.
const TECHNICAL_JARGON = /\b(?:installation evidence|adoption remains unverified|native window inspection|beyond its normal restrictions)\b/i;

export function requestsPrompt(text) {
  return PROMPT_REQUEST.test(String(text || ''));
}

/** The cockpit's Goal:/Task: lines are for the cockpit, never for the chat. */
export function stripCockpitLines(text) {
  return replyParts(text).map(part => part.code ? part.text : part.text
    .replace(COCKPIT, '')
    .replace(STATUS_LINE, '')
    .replace(STATUS_WORD, (hit) => (/:\s*$/.test(hit) && !/^[ \t]*[—–-]/.test(hit) ? '' : /:\s*$/.test(hit) ? ':' : ''))
    .replace(/\s*\[done-when\][\s\S]*?\[\/done-when\]\s*/gi, ' ')
    .replace(/\s*\[(?:done|checked):[^\]]*\]/gi, '')).join('').trim();
}

/** The reply contract as one short instruction added to every turn. */
// S2.97 (Noam R-26066..R-26068, R-26153/R-26154, 10 Nov): "I have no clue what this is about and I must know always";
// "concise, less technical, with bullet points ... super clear where we are and what is the status and what we need to do".
// One shape for every answer, in every language: what it is about first, then only the groups that have something.
export const ANSWER_SHAPE = {
  en: 'Line 1 says what this is about, in a few everyday words Noam would use himself ("About: updating Claude"). If you report on work, follow with short bullets, one line each, only the groups that have something: "Done:", "Not done:", "Needs you:" (what exactly he has to do or decide). Last line: what happens next. A simple question gets one or two plain lines after the About line, no bullets. Exception: when Noam asks for a project review, audit, critique, or explanation, do not force "Done/Not done" bullets—give a clear, readable breakdown in plain words answering every part he asked for. Everyday words only: no technical terms ("verified", "evidence", "unverified", "inspection", "coverage", "installed copy"), no ids, hashes, codes or file paths. Keep status updates to at most 8 short lines; reviews/explanations may be longer when needed.',
  he: 'השורה הראשונה אומרת על מה מדובר, בכמה מילים פשוטות שנועם עצמו היה משתמש בהן ("על מה: עדכון Claude"). אם זה דיווח על עבודה שוטפת, אחריה תבליטים קצרים, שורה לכל אחד, ורק הקבוצות שיש בהן משהו: "בוצע:", "לא בוצע:", "צריך אותך:" (מה בדיוק עליו לעשות או להחליט), ושורה אחרונה: מה קורה הלאה. חריג חשוב: כשנועם מבקש ביקורת, סקירה, הסבר או ניתוח של פרויקט — אל תדחוס לתבנית "בוצע / לא בוצע" ואל תחתוך ל-8 שורות; תן תשובה ברורה, מסודרת ומלאה במילים פשוטות שעונה ישירות על כל מה שביקש. מילים יומיומיות בלבד: בלי מזהים, קודים או נתיבי קבצים.',
};
// S2.99 (Noam 10 Nov, decided by button on his real screens): how a bot behaves around his answers and its own bookkeeping.
export const QUIET_CHAT_RULES = [
  'Right after Noam answers a question of yours, your next line says what you are doing with his answer now and what he will get, in one plain line ("Making the fight bloody and brutal now; the new video is ready in about 10 minutes."). Never a line that only says something was recorded, handed over or noted.',
  'Never tell Noam about your own tracking, marking, request, checking or verifying tools, or that something "stays unverified": that is your housekeeping, not his.',
  'Never write "the questions above" and never end with a "Waiting for Noam" sentence. When you need an answer he has not given, put that question in this reply again as a question card. One question per reply; if you have several, ask the most important one and the next one after he answers.',
  'When messages of his did not reach a helper (it had closed), do not tell him about delivery. Read them, act on them yourself or start a new helper with them, and tell him in one plain line what you did.',
];

// S2.58 (Manager Agent 1/9): standing manager rules carried into every bot turn, aligned with reply-contract (never promise clock check times).
export const MANAGER_RULES = [
  'Acknowledge Noam’s request first and state the brief plan before delegating work to a helper.',
  'Update on each real state change (started, blocked, finished); never promise an arbitrary clock check time — the system posts progress automatically.',
  'When waiting, always name what we wait for (machine/helper or Noam) and a realistic time range; if an estimate slips, say so out loud.',
  'Escalate real blocks immediately with one concrete choice instead of silently retrying or falling back to a broken path.',
  'Know where we stand (done, running, waiting, blocked, next step) from the system record without waking idle helpers.',
];

/**
 * S2.99 decision 5 (Noam 10 Nov, by button): a bot that waits on him ends with the question itself, never with a "Waiting for Noam"
 * sentence. When a reply carries a question card, a closing line that only says it is waiting for him is dropped. Pure.
 */
const WAITING_LINE = /^[ \t]*(?:\*\*)?(?:Waiting for (?:Noam|you)|Needs you|ממתין לנועם|מחכה לנועם|ממתין לך|מחכה לך|ממתינה לך)(?:\*\*)?\s*[:：—-][^\n]*$/i;
export function dropWaitingLine(text) {
  const lines = String(text || '').split('\n');
  let last = lines.length - 1;
  while (last >= 0 && !lines[last].trim()) last--;
  if (last < 1 || !WAITING_LINE.test(lines[last])) return String(text || '');
  return lines.slice(0, last).join('\n').trimEnd();
}

export function replyHint(ownerText) {
  const lang = languageOf(ownerText);
  const detailed = requestsDetailedAnswer(ownerText);
  if (lang === 'he') {
    if (detailed) {
      return '[Reply contract: write to Noam only in Hebrew, labels included (no "Try:", "Goal:", "Task:"). Start with a short "על מה:" line, then answer his review/audit/explanation request thoroughly and clearly in plain, everyday Hebrew with natural headings or bullets—do NOT squeeze it into the 8-line "בוצע / לא בוצע" status template. No ids, hashes or terminal ids. Links and names can stay as they are.]';
    }
    return '[Reply contract: write to Noam only in Hebrew, labels included (no "Try:", "Goal:", "Task:"). Use the answer shape from your instructions: first line "על מה:", then only what applies of "בוצע:", "לא בוצע:", "צריך אותך:", then what happens next. Short lines, everyday words, no ids, hashes or terminal ids (say which agent in plain words); details only if he asks. Links and names can stay as they are.]';
  }
  if (detailed) {
    return '[Reply contract: Noam asked for a review, audit, or explanation. Do not squeeze the reply into "Done/Not done" bullets or 8 lines; give a clear, readable breakdown in plain everyday words answering everything he asked.]';
  }
  return '';
}

/**
 * S2.96 (Noam R-26015, 10 Nov screenshot: a Hebrew chat got a question card in English). The reply contract was never applied to
 * a reply that carries a question card, so its language was never checked. Pure: { kind, instruction } or null.
 */
export function questionLanguageProblem(ownerText, question) {
  if (!question || languageOf(ownerText) !== 'he') return null;
  const words = [question.text, ...(question.options || [])].filter(Boolean).join('\n');
  if (!replyLanguageProblem(ownerText, words)) return null;
  const optionLines = (question.options || []).map((opt, idx) => `${idx + 1}. ${opt}`).join('\n');
  const cardDetail = [question.text ? `Question: ${question.text}` : '', optionLines ? `Choices:\n${optionLines}` : ''].filter(Boolean).join('\n');
  return {
    kind: 'card-language',
    instruction: `[Reply contract] Noam wrote to you in Hebrew, but your question card (the question or its choices) was not in Hebrew. Send the same reply and the same question card again now, in Hebrew only: the question, every choice and the words around it. Do not repeat the work.${cardDetail ? `\n\nHeld question card:\n${cardDetail}` : ''}`,
  };
}

/** { kind, instruction } when the reply breaks the contract, else null. */
export function replyProblem(ownerText, replyText, facts = {}) {
  const parts = replyParts(replyText);
  const payloads = parts.filter(part => part.code && part.closed && part.content.trim());
  // Validate the requested deliverable before style. Announcing it exists does
  // not deliver it; content inside the payload is never a new agent claim.
  const prose = parts.map(part => part.code ? '\n' : part.text).join('');
  if ((requestsPrompt(ownerText) || PASTE_PROMPT.test(prose)) && payloads.length !== 1)
    return { kind: 'prompt', instruction: '[Reply contract] Print the entire requested prompt in this reply inside one complete, nonempty fenced markdown block. A claim that it was provided above, sent or ready cannot replace the content. Preserve the full prompt; do not repeat the work.' };
  replyText = prose;
  const lang = replyLanguageProblem(ownerText, replyText);
  if (lang) return { kind: 'language', instruction: '[Reply contract] Noam wrote to you in Hebrew, but your last reply was not in Hebrew. Write the same answer again now, in Hebrew only, in at most 4 short lines. Do not repeat the work.' };
  if (languageOf(ownerText) === 'he' && ENGLISH_LABEL.test(String(replyText || '').replace(/https?:\/\/\S+/g, ' ')))
    return { kind: 'labels', instruction: '[Reply contract] Your last reply mixed English labels (like "Try:" or "Goal:") into Hebrew text. Write the same answer again now in Hebrew only, labels included, in at most 4 short lines. Do not repeat the work.' };
  if (PLUMBING_ID.test(String(replyText || '').replace(/https?:\/\/\S+/g, ' ')))
    return { kind: 'ids', instruction: '[Reply contract] Your last reply contained internal ids or hashes (terminal ids, commit ids). Write the same answer again now without any of them, in at most 4 short lines. Say which agent or what it is in plain words. Do not repeat the work.' };
  if (CHECK_TIME_PROMISE.test(String(replyText || '')))
    return { kind: 'promise', instruction: '[Reply contract] Your last reply promises a check or a report at a specific time. Do not promise times: the system itself posts the agent\'s own latest step every 5 minutes, and you are woken when it finishes or is blocked. Write the answer again now without any promised time: what is true now, what is open, what happens next.' };
  if (facts.running === 0 && PROGRESS_CLAIM.test(String(replyText || '')))
    return { kind: 'phantom', instruction: '[Reply contract] Your last reply says work is in progress, but nothing is running for you right now. Do not claim progress that is not there. Write the answer again now: say plainly what is true (nothing is running yet), then either start the work now and say what you started and how long it usually takes, or ask Noam the one thing you need.' };
  if (BLOCKED.test(String(replyText || '')) && CARRIES_ON.test(String(replyText || '')))
    return { kind: 'blocked', instruction: '[Reply contract] Your last reply says a step was blocked but lets the old way carry on. Do not continue the old way. First look for a way around the block inside what you may already use (a temporary folder in the project, a local install) and take it. Only if there is none, write the answer again now: say in one line exactly what is blocked and what you need, and ask Noam with one question card (Allow / Not now; for a folder end with [access: /absolute/folder]). Stop the slower fallback until he answers.' };
  if ((DEAD_ALLOW.test(String(replyText || '')) || STATUS_CODE.test(String(replyText || '').replace(/https?:\/\/\S+|`[^`]*`|\/[\w./-]+/g, ' '))) && !/\[access:/i.test(String(replyText || '')))
    return { kind: 'dead-allow', instruction: '[Reply contract] Your last reply told Noam to press Allow or showed an internal status word (like manual_action_required). No such button exists in the chat. If you need access to a folder, end the reply with the line [access: /full/folder/path] and the chat will show a real Allow / Not now card. If you need a decision, ask with one question card (the question block with choices). Otherwise do it yourself. Write the answer again now in plain words, at most 4 short lines. Do not repeat the work.' };
  if (MANUAL_ERRAND.test(String(replyText || '')))
    return { kind: 'errand', instruction: '[Reply contract] Your last reply asked Noam to open or click something in a terminal or tab. Do not send him on errands. Do it yourself, or ask him with one question card (the question block with choices). Write the answer again now in at most 4 short lines.' };
  if (PLUMBING_TALK.test(String(replyText || '')))
    return { kind: 'plumbing', instruction: '[Reply contract] Your last reply told Noam about a saving or tracking problem. That is not his to handle. Write the answer again now without it, in at most 4 short lines: what is true now, what is open, what happens next. If a request is finished and checked, end with one [done: R-..] line instead of running a command.' };
  if (TECHNICAL_JARGON.test(String(replyText || '')))
    return { kind: 'jargon', instruction: `[Reply contract] Your last reply used technical verification jargon. Rewrite it in plain everyday words using this shape: ${languageOf(ownerText) === 'he' ? ANSWER_SHAPE.he : ANSWER_SHAPE.en} Do not repeat the work.` };
  if (words(replyText) < 60 && ANNOUNCES.test(String(replyText || '')) && !PENDING.test(String(replyText || '')) && !HAS_CONTENT.test(String(replyText || '')))
    return { kind: 'empty', instruction: '[Reply contract] Your last reply says a result is ready but does not give it. Write the actual findings now: the key facts and numbers Noam asked for, in at most 4 short lines, or a link to open the result. Do not repeat the work.' };
  const isStructured = String(replyText || '').trim().split('\n').filter((l) => l.trim()).length >= 3;
  const wordLimit = requestsDetailedAnswer(ownerText) && isStructured ? MAX_WORDS_DETAILED : MAX_WORDS;
  if (words(replyText) > wordLimit)
    return { kind: 'long', instruction: `[Reply contract] Your last reply was too long. Write the same answer again now, much shorter, in this shape: ${languageOf(ownerText) === 'he' ? ANSWER_SHAPE.he : ANSWER_SHAPE.en} Do not repeat the work.` };
  return null;
}

/** The bot ends a reply with [done: R-1, R-2] for requests it finished and checked; the line is taken out of the chat and the ids returned. */
export function takeDoneBlock(text) {
  const t = String(text || '');
  let ids = null;
  const result = replyParts(t).map(part => {
    if (part.code || ids) return part.text;
    return part.text.replace(/\s*\[done:\s*([^\]]*)\]/i, (_match, raw) => {
      ids = [...new Set(raw.match(/R-\d+/g) || [])];
      return '';
    });
  }).join('');
  return { text: ids ? result.trim() : t, ids: ids || [] };
}
