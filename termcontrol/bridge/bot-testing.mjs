import { linkProblem, loadLedger, record } from './requirements.mjs';
import { hasBrowserReceipt } from './browser-receipts.mjs';
import { replyProse, requestsPrompt } from './reply-contract.mjs';

import { testingInstructions } from './testing-instructions.mjs';
export { testingInstructions } from './testing-instructions.mjs';

// The attribution guard and announcement check must agree on every boundary.
const DELIVERY_PREDICATE = /\b(?:ready|fixed|deployed|released|shipped|fix\s+(?:is|works))\b|(?:^|[^\p{L}\p{N}_])ו?(?:תוקן|תיקנתי|תיקנו|מוכן לבדיקה|מוכנה לבדיקה|הותקנה|הותקן|נמסרה|נמסר|הושקה|הושק)(?=$|[^\p{L}\p{N}_])/iu;

function deliveryProse(text) {
  // Quoted reports are evidence under discussion, not the speaker's handoff.
  return replyProse(text)
    .replace(/^\s*>.*$/gm, '')
    .replace(/"[^"\n]*"|“[^”]*”|«[^»]*»/g, '');
}

function withoutAttributedDelivery(prose) {
  // A dated result attributed to an identified agent is also observation.
  // Only its first installation proposition is recognized, with a bounded
  // noun phrase that cannot consume another ready/fixed predicate.
  prose = prose.replace(/(?:^|[^\p{L}\p{N}_])לפי תוצאת הסוכן [a-f0-9]{8,12} מ־\d{2}:\d{2},\s*((?:תיקון|התיקון|העדכון|הגרסה)(?:\s+[\p{L}\p{N}_'’־-]+){0,10}?)\s+(?:הותקן|הותקנה)(?=$|[^\p{L}\p{N}_])/giu,
    (whole, subject) => DELIVERY_PREDICATE.test(subject) ? whole : ' ');
  // Coordination may report what another agent said without announcing delivery.
  // Remove only this small explicit proposition, never the rest of its sentence:
  // a following independent 'ready/fixed' claim still needs the ordinary proof.
  prose = prose.replace(/(?:^|[^\p{L}\p{N}_])(?:הסוכן(?:\s+(?:המזוהה|האחר|האחראי))?\s+(?:דיווח|אמר|כתב)\s+ש(?:התיקון|העדכון|הגרסה)\s+(?:הותקן|הותקנה|תוקן|תוקנה|מוכן לבדיקה|מוכנה לבדיקה))(?=$|[^\p{L}\p{N}_])/giu, ' ')
    .replace(/\bthe agent\s+(?:reported|said|wrote)\s+(?:that\s+)?(?:the (?:fix|update|version)|it)\s+(?:is|was|has been)\s+(?:ready(?: to test)?|fixed|deployed|released|shipped)\b/gi, ' ');
  return prose;
}

// Explicit attribution is necessary; both existing delivery policies must also
// agree that its unconsumed prose makes no independent delivery claim.
export function isAttributedDeliveryObservation(text) {
  const prose=deliveryProse(text), residual=withoutAttributedDelivery(prose);
  return residual!==prose && !reportsDelivery(residual)
    && !reportsDelivery(residual,{attributedObservations:true});
}

export function reportsDelivery(text, { attributedObservations = false } = {}) {
  let prose=deliveryProse(text);
  // Readiness to perform an ordinary conversational action is a future action,
  // rather than a delivered result. Keep readiness to test/use/ship gated, and
  // remove only this predicate so an independent repair claim still counts.
  prose = prose.replace(/\bready(?=\s+to\s+(?!(?:test|try|use|ship|deploy|release)\b)[a-z]+\b)/gi, '');
  if (attributedObservations === true) prose=withoutAttributedDelivery(prose);
  // In the optional mode a disclaimer about some other evidence cannot negate
  // an independent delivery clause. Default handoff classification is unchanged.
  const clauses = attributedObservations === true
    ? prose.split(/[.!?;,\n]|\b(?:but|however|and|while)\b|\s+(?:אבל|אך)\s+/iu)
    : prose.split(/[.!?;\n]/);
  return clauses.some((line) => {
    // A bare version label (including Hebrew status headings) asserts no delivery.
    const delivery = new RegExp(DELIVERY_PREDICATE.source, 'giu');
    if (attributedObservations === true) return [...line.matchAll(delivery)].some(claim => {
      // Retain the ordinary broad "fix is" guard for independent claims.
      // A following explicit negation still leaves negative readiness negative.
      if (/^fix\s+is$/i.test(claim[0])
        && /^\s+(?:not|never|pending|unverified)\b/i.test(line.slice(claim.index+claim[0].length))) return false;
      const before = line.slice(0, claim.index);
      // Negation/future belongs before its predicate. A later disclaimer about
      // another evidence surface must never hide an independent positive claim.
      return !/(?:\b(?:not|isn't|aren't|wasn't|never|will)|(?:^|[^\p{L}\p{N}_])(?:לא|טרם|אתקן|תהיה))(?:\s+[\p{L}'’]+){0,3}\s*$/iu.test(before);
    });
    if (/\b(?:not|isn't|aren't|wasn't|never|will|unverified|pending)\b|(?:^|[^\p{L}\p{N}_])(?:לא|טרם|אתקן|תהיה)(?=$|[^\p{L}\p{N}_])/iu.test(line)) return false;
    return delivery.test(line);
  });
}

function reportingCorrection(problem) {
  return `${problem} This is an internal reporting check: correct the handoff or continue the work; do not send Noam a status reply about this reminder.`;
}

/** A browser receipt proves the bot opened it; the GET check rejects broken pages now. */
export function testingHandoffProblem(text, { botId, since = Date.now() - 30 * 60_000, markedReady = false, requestText = '', hasReceipt = hasBrowserReceipt, checkLink = linkProblem, receiptDir } = {}) {
  // A ledger readiness transition is supplementary evidence for its bound work
  // request. It cannot turn a prompt delivery or a stop acknowledgment into a
  // runtime handoff. Independent affirmative claims always retain their gate.
  const conversationalRequest = requestsPrompt(requestText)
    || /^(?:please\s+)?(?:stop|cancel|pause)\b|^(?:תעצור|עצור|תפסיק|הפסק|בטל|תבטל)(?:\s|[.!?]|$)/iu.test(String(requestText || '').trim());
  if (!botId || (!reportsDelivery(text) && (!markedReady || conversationalRequest))) return null;
  const instruction = testingInstructions(replyProse(text));
  if (!instruction?.link) return reportingCorrection('Before reporting a fix, version or ready item, include one plain line: Try: <specific action> <working https://link>. Open that link yourself with the browser first.');
  if (instruction.tryText.length < 8 || instruction.tryText.split(/\s+/).length < 2) return reportingCorrection('The Try: line needs a specific action Noam can perform, beside the link.');
  if (!hasReceipt({ botId, url: instruction.link, since }, receiptDir ? { dir: receiptDir } : {})) return reportingCorrection('Open the Try: link yourself with the browser in this turn before reporting it ready; no successful browser receipt exists for this bot and link.');
  const bad = checkLink(instruction.link);
  return bad ? reportingCorrection(`The Try: link must work: ${bad}`) : null;
}

/** The requirements ledger remains the sole authority, including legacy incomplete handoffs. */
export function tryNowItems(items) {
  return items.filter((it) => it.status === 'ready').map((it) => {
    const instruction = it.testing || testingInstructions(it.note) || testingInstructions(it.evidence?.at(-1)?.what);
    return { id: it.id, words: it.words, link: instruction?.link || null, tryText: instruction?.tryText || null };
  });
}

export function readyThisTurn(items, botId, since) {
  return items.filter((it) => it.source === `bot:${botId}` && it.status === 'ready' && (Number(it.statusAt) || Date.parse(it.statusAt)) >= since);
}

export function saveTestingHandoff(text, botId, since, options = {}) {
  const instruction = testingInstructions(replyProse(text));
  if (!instruction?.link) return;
  const items = readyThisTurn([...loadLedger(options).items.values()], botId, since);
  if (items.length === 1) record(items.map((it) => ({ e: 'testing-handoff', id: it.id, ...instruction, by: `bot:${botId}` })), options);
}
