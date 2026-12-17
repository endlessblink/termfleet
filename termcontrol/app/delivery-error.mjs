// Why an answer or a message did not reach the terminal, in words a person can act on.
// A card never shows a raw code (Q.51, Noam 17 Dec 2026: "startup_menu_not_open; nothing was sent" on the phone).

const SCREEN_CHANGED = ['Not sent: the terminal screen changed. Tap again to retry.', 'התשובה לא נשלחה: המסך של הטרמינל השתנה. אפשר ללחוץ שוב.'];

const KNOWN = [
  [/request changed|question changed|no longer current/i, 'The question changed. Refresh and review it again.', 'השאלה השתנתה. רעננו ובדקו אותה שוב.'],
  [/already.*(sent|dispatch)|already answered/i, 'An answer has already been sent. Check the terminal.', 'תשובה כבר נשלחה. בדקו במסוף.'],
  [/Custom answers are disabled/i, 'Custom answers are disabled until this terminal form is verified.', 'תשובות אישיות מושבתות עד לאימות הטופס הזה.'],
  [/startup_menu_not_open|not verified on the current terminal screen|current terminal question could not be verified|menu is no longer open/i, ...SCREEN_CHANGED],
  [/not running any more|original_run_ended|original_process_ended|run_unavailable/i, 'Not sent: this terminal is no longer running.', 'התשובה לא נשלחה: הטרמינל הזה כבר לא פועל.'],
  [/could not be stopped/i, 'The helper could not be stopped. Tap again to retry.', 'לא הצלחתי לעצור את העוזר. אפשר ללחוץ שוב.'],
  [/screen is unavailable|screen_unavailable/i, 'The terminal screen could not be read. Check the terminal before trying again.', 'לא הצלחתי לקרוא את מסך הטרמינל. כדאי לבדוק במסוף לפני שמנסים שוב.'],
  [/connection is unavailable|terminal service refused|ECONNREFUSED|EPIPE/i, 'Not sent: the terminal service is not answering. Try again in a moment.', 'התשובה לא נשלחה: שירות הטרמינלים לא עונה. אפשר לנסות שוב בעוד רגע.'],
];

/** The words for one delivery error. locale is 'he' or 'en'. */
export function deliveryError(message, locale = 'he') {
  const text = String(message || '');
  const known = KNOWN.find(([pattern]) => pattern.test(text));
  if (known) return locale === 'he' ? known[2] : known[1];
  // Anything carrying a code (a_b_c) is never shown as is.
  if (/\b[a-z]+(?:_[a-z]+){2,}\b/.test(text)) return locale === 'he' ? 'לא הצלחתי לוודא שהתשובה הגיעה. כדאי לבדוק במסוף לפני שלוחצים שוב.' : 'Could not confirm the answer arrived. Check the terminal before tapping again.';
  // Sentences the bridge already wrote for people stay; in Hebrew an English sentence gets a Hebrew one instead.
  if (locale === 'he' && text && !/[֐-׿]/.test(text)) return 'לא הצלחתי לוודא שהתשובה הגיעה. כדאי לבדוק במסוף לפני שלוחצים שוב.';
  return text;
}
