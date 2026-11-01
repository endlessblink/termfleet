// Noam 2026-11-01 (R-21602): "I talk to it in hebrew and it writes in english". The prompt already asks for his language; this is the gate:
// a reply that is not in the language he wrote is held and rewritten once before it shows. Pure.
const HEB = /[֐-׿]/g;
const LATIN = /[A-Za-z]/g;
// Code, links, ids and hashes are not language.
const strip = (t) => String(t || '').replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/(?:~|\.{0,2})?\/[\w.\-~/@%+]+/g, ' ').replace(/\b[0-9a-f]{7,}\b/gi, ' ');
const count = (t, re) => (strip(t).match(re) || []).length;

/** 'he' when most of his letters are Hebrew, 'en' when most are Latin, else null (too little text to say). */
export function languageOf(text) {
  const h = count(text, HEB), l = count(text, LATIN);
  if (h + l < 6) return null;
  return h >= l ? 'he' : 'en';
}

/** A short instruction for the turn, or '' when his language is unknown. */
export function languageHint(ownerText) {
  const lang = languageOf(ownerText);
  return lang === 'he' ? '[Reply language: Hebrew. Noam wrote in Hebrew; write every sentence to him in Hebrew. Names, commands and links can stay as they are.]' : '';
}

/** A problem string when the reply is not in the language Noam wrote, else ''. Only Hebrew is enforced: his English messages accept any reply. */
export function replyLanguageProblem(ownerText, replyText) {
  if (languageOf(ownerText) !== 'he') return '';
  const h = count(replyText, HEB), l = count(replyText, LATIN);
  if (h + l < 20) return '';           // a short reply or a mostly-code one is not judged
  return h / (h + l) < 0.3 ? 'The reply is not in Hebrew, but Noam wrote in Hebrew.' : '';
}
