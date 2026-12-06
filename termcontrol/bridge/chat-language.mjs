/**
 * TF-264 (6 Dec 2026). Commit 0876081e3 asked "is this a Hebrew chat?" through a helper that was never defined: one caller
 * swallowed the crash and always answered "no", the other let it through and Noam's chat showed
 * "Work paused before continuing: this.lastOwnerText is not a function" with the bot paused. These two are the only places
 * that decide the language of a system line and that turn a bridge failure into a chat line.
 */
import fs from 'node:fs';
import path from 'node:path';

const HEBREW = /[\u0590-\u05ff]/;

/**
 * The one answer to "does Noam write in Hebrew in this chat". His own typed words decide (a tapped card answer carries the
 * card's label, not his language); any of his last five counts, so one English word never flips it. It never throws: wording
 * a line must not be able to stop a turn.
 */
export function isHebrewChat(bots, id) {
  try {
    return bots.messages(id).filter((m) => m.role === 'operator' && !m.from && !m.questionAnswer && String(m.text || '').trim())
      .slice(-5).some((m) => HEBREW.test(String(m.text)));
  } catch { return false; }
}

/**
 * The one door for "something inside the bridge threw while a turn was finishing". The chat gets a plain line in his language;
 * the raw exception is kept on the pause (`blocked.detail`) and in the bot's run log, never as a chat line.
 */
export function pauseAfterFailure(bots, id, task, error) {
  const detail = String(error?.stack || error?.message || error || '').slice(0, 4000);
  try { fs.appendFileSync(path.join(bots.folder(id), 'last-run.log'), `${new Date(bots.now()).toISOString()} bridge failure while finishing a turn: ${detail}\n`, { mode: 0o600 }); } catch { /* the log is evidence only */ }
  bots.queues.finish(id, 'moved');
  bots.holdProviderWork(id, task, isHebrewChat(bots, id)
    ? 'העבודה נעצרה בגלל תקלה פנימית אצלנו, לא בגלל ההודעה שלך. ההודעה שמורה; אפשר לשלוח אותה שוב.'
    : 'Work stopped because of a fault on our side, not because of your message. Your message is kept; you can send it again.', { detail });
}
