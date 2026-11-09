// S2.87: the bot may say it is waiting for Noam's answer only while a card carrying that question is open.
// Checked in code against the chat rows, never left to the model's wording.
const WAITS = /(?:\b(?:waiting|waits|awaiting)\b[^.\n]{0,40}\b(?:your|noam'?s)\s+(?:answer|reply|decision|input|go[- ]?ahead|approval)\b|\bwaiting for you\b|ממתינ[הים]?\s+(?:ל(?:תשובה|החלטה|אישור)\s+שלך|לך)|ממתינ[הים]?\s+ל(?:אישור|תשובת|החלטת|הרשאת)ך(?![\u0590-\u05ff])|(?:בקשת|שאלת)\s+ה?(?:גישה|הרשאה|אישור)[^.\n]{0,25}(?:מופיע|מוצג)[הת]?[^.\n]{0,15}(?:למעלה|בכרטיס)|ממתינ[הים]?\s+ל(?:הרשאת|הרשאה|אישור)[^.\n]{0,30}(?:שהצגתי|שביקשתי|למעלה)|\bwaiting (?:for|on) (?:the )?(?:access )?(?:permission|approval)\b[^.\n]{0,40}\b(?:above|I (?:showed|presented|asked))\b)/i;

export const claimsWaiting = (text) => WAITS.test(String(text || ''));

/** A bot row with a question nobody answered yet, or a terminal prompt still pinned for him. */
export function openCards(rows = []) {
  return rows.filter((m) => (m.role === 'bot' && m.question && !m.questionResolution && !m.duplicate && !m.withdrawn)
    || (m.role === 'terminal-ask' && !m.duplicate && !m.resolved && !m.answered && !m.dismissed));
}

export function waitingWithoutCard(text, { hasQuestion = false, rows = [] } = {}) {
  return claimsWaiting(text) && !hasQuestion && openCards(rows).length === 0;
}
