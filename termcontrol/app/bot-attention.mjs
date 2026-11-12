// Presentation only: questions must already have been reconciled by the caller.
// Historical chat messages and requirement statuses never imply a new question.
const text = value => typeof value === 'string' && value.trim() ? value : '';
const list = value => Array.isArray(value) ? value : [];
const pair = value => [value, value];
const status = (label, words, details) => ({
  kind: 'status', label, text: words, action: ['View details', 'הצגת פרטים'], target: null, details,
});

const reportReasons = {
  'ordinary-answer-returned': ['The answer was returned. Automatic artifact checking is unavailable.', 'התשובה נמסרה. בדיקה אוטומטית של התוצר אינה זמינה.'],
  'saved-report-unverified': ['A saved report record could not be verified. This does not establish authentic report debt or delivery permission.', 'לא ניתן לאמת רשומת תשובה שמורה. הרשומה אינה מוכיחה חובת מסירה אמיתית או הרשאת מסירה.'],
  'checker-unsupported': ['No supported checker is reserved for this result.', 'לא נשמר בודק נתמך לתוצאה הזאת.'],
  'receiver-not-reserved': ['Report-only delivery was not reserved before this work. Historical permission cannot be upgraded automatically.', 'מסירה בלבד לא נשמרה לפני העבודה הזאת. אי אפשר לשדרג הרשאה היסטורית אוטומטית.'],
  'report-save-unconfirmed': ['A report save was attempted but its outcome is unconfirmed. It will not be retried automatically.', 'נעשה ניסיון לשמור תשובה, אך התוצאה לא אושרה. לא יתבצע ניסיון חוזר אוטומטי.'],
  'report-authority-paused': ['The bot was paused, which revoked this report-only permission. Resuming does not restore it.', 'הבוט הושהה ולכן הרשאת המסירה הזאת בוטלה. חידוש הפעילות אינו משחזר אותה.'],
  'report-authority-route-changed': ['The provider or conversation changed, which revoked this report-only permission.', 'הספק או השיחה השתנו ולכן הרשאת המסירה הזאת בוטלה.'],
  'report-authority-unverified': ['The saved report-only permission could not be verified.', 'לא ניתן לאמת את הרשאת המסירה השמורה.'],
  'full-result-not-captured': ['The complete result has not been captured. A preview cannot establish a checked answer.', 'התוצאה המלאה טרם נשמרה. תצוגה מקדימה אינה מוכיחה תשובה בדוקה.'],
  'exact-result-unverified': ['A result bound to the exact original assignment has not been verified.', 'טרם אומתה תוצאה ששייכת בדיוק למשימה המקורית.'],
  'current-admission-unverified': ['Current delivery permission and checker evidence have not been verified.', 'טרם אומתו הרשאת המסירה הנוכחית וראיות הבדיקה.'],
};

export function botDiagnostics(bot) {
  const sources = list(bot?.helperDelivery?.sources).filter(value => text(value));
  const unresolved = bot?.helperDelivery?.unresolved;
  const helperFailure = sources.length || (typeof unresolved === 'number' && Number.isFinite(unresolved) && unresolved > 0);
  const authority = list(bot?.helperDelivery?.continuations).some(item => item?.authorityDiagnostic?.code === 'authority-unverified');
  const reports = list(bot?.helperDelivery?.reports).filter(item => (item?.state === 'owed' || item?.state === 'unverified' && item?.code === 'saved-report-unverified' || item?.state === 'returned' && item?.code === 'ordinary-answer-returned') && Object.hasOwn(reportReasons, item?.code));
  const owed = reports.some(item => item.state === 'owed');
  const unverified = reports.some(item => item.state === 'unverified');
  const reportLabel = owed ? ['Answer still owed', 'עדיין חסרה תשובה'] : unverified ? ['Saved report unverified', 'הרשומה השמורה לא אומתה'] : ['Answer returned', 'התשובה נמסרה'];
  const reportSummary = owed ? ['A checked answer is still owed in this chat.', 'עדיין חסרה תשובה בדוקה בשיחה הזאת.'] : reportReasons[unverified ? 'saved-report-unverified' : 'ordinary-answer-returned'];
  if (!helperFailure && !authority && !reports.length) return null;
  const explanation = ['Automatic continuation is unavailable because current permission and blocking conditions have not been verified.', 'המשך אוטומטי אינו זמין כי ההרשאה והחסימות הנוכחיות לא אומתו.'];
  return { ...status(
    reports.length ? reportLabel : helperFailure ? ['Update not verified', 'העדכון לא אומת'] : ['Continuation authority unverified', 'סמכות ההמשך לא אומתה'],
    reports.length ? reportSummary : helperFailure ? ['A helper update could not be checked. No question for you is attached.', 'לא ניתן לבדוק עדכון מסוכן עזר. לא מצורפת שאלה עבורכם.'] : explanation,
    [...(owed ? [['A checked answer is still owed in this chat.', 'עדיין חסרה תשובה בדוקה בשיחה הזאת.']] : []), ...[...new Set(reports.map(item => item.code))].map(code => reportReasons[code]), ...(helperFailure ? sources.length ? sources : ['The helper update has not been verified.'] : []), ...(authority ? [explanation[0]] : [])],
  ), diagnosticOnly: true };
}

export function botAttention(bot, { questions = null, messages = [], full = false } = {}) {
  if (!bot || typeof bot !== 'object' || Array.isArray(bot)) return null;
  const question = list(questions === null ? bot.pendingQuestions : questions).find(q => q && text(q.id) && ['bot', 'terminal'].includes(q.kind) && text(q.text));
  if (question) return {
    kind: 'question', label: ['Needs you', 'נדרש מענה'], text: pair(question.text),
    action: ['Open question', 'פתיחת השאלה'], target: { id: question.id, kind: question.kind }, details: [],
  };

  const ask = text(bot.blocked?.ask);
  if (bot.state === 'needs-you' && ask) {
    const blockedAt = Number.isFinite(bot.blocked.at) ? bot.blocked.at : null;
    const matching = list(messages).filter(m => m && m.role === 'needs-you' && text(m.id)
      && text(m.text).trim() === ask.trim()
      && (blockedAt === null || (Number.isFinite(m.at) && m.at >= blockedAt)))
      .sort((a, b) => (b.at || 0) - (a.at || 0))[0];
    return {
      kind: 'blocked', label: ['Needs you', 'נדרש מענה'], text: pair(ask),
      action: matching ? ['Open request', 'פתיחת הבקשה'] : ['Open chat', 'פתיחת השיחה'],
      target: matching ? { id: matching.id, kind: 'blocked' } : null,
      details: matching ? [] : [full ? 'The current request is not attached to a message in this chat.' : 'Open the chat to check the current request; its message is not attached here.'],
    };
  }

  const diagnostic = botDiagnostics(bot);
  if (diagnostic) return diagnostic;

  if (typeof bot.helpersAsking === 'number' && bot.helpersAsking > 0) return status(
    ['Question unavailable', 'השאלה אינה זמינה'],
    ['A helper may have a question, but its current question is not attached.', 'ייתכן שלסוכן עזר יש שאלה, אך השאלה הנוכחית אינה מצורפת.'],
    ['No current helper question is attached.'],
  );

  if (bot.state === 'needs-you' && !(Array.isArray(questions) && list(bot.pendingQuestions).length)) return status(
    ['Status needs checking', 'צריך לבדוק את המצב'],
    ['This status has no current question or request attached.', 'לא מצורפת למצב הזה שאלה או בקשה נוכחית.'],
    [full ? 'No current question, request or unverified helper update was attached.' : 'Open the chat to check its current status.'],
  );
  return null;
}
