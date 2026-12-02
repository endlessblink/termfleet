/**
 * Contextual 2-line synthesis for terminal topics & sidebar summaries.
 * Normalizes raw prompt typos/chatter and pairs intent with live context
 * (e.g. "Fixing bot terminal reliability" / "No terminal opened by bot").
 */

const TYPO_FIXES: Array<[RegExp, string]> = [
  [/\baws\b/gi, "was"],
  [/\bserach\b/gi, "search"],
  [/\binstrance\b/gi, "instance"],
  [/\bcognisely\b/gi, "concisely"],
  [/\brelaibly\b/gi, "reliably"],
  [/\bmeshh\b/gi, "mess"],
  [/\banthing\b/gi, "anything"],
  [/\bsoe\b/gi, "so"],
];

const LEAD_FILLER_RE =
  /^(?:this session is about|we['’]re|i['’]m|i\s+|please|can you|could you|i (?:want|need) (?:you )?to|lets?|let['’]s|for example\s+|so\s+)\s*/i;

const ACTION_VERB_MAP: Array<[RegExp, string]> = [
  [/\b(?:fix|bug|broken|fail(?:ing|ed)?|not working|doesn['’]t|didn['’]t|no terminal|stuck|crash|error|issue|reliability|sub\s*par)\b/i, "Fixing"],
  [/\b(?:redesign|rework|overhaul)\b/i, "Redesigning"],
  [/\b(?:build|creat(?:e|ing)|add(?:ing)?|implement|scaffold|new)\b/i, "Building"],
  [/\b(?:improv(?:e|ing)|clean|refactor|optimiz|polish|better)\b/i, "Improving"],
  [/\b(?:investigat|diagnos|check|why|audit|trace|find out)\b/i, "Investigating"],
  [/\b(?:updat(?:e|ing)|upgrad|migrat|sync|install)\b/i, "Updating"],
];

export function normalizePromptTypos(text: string): string {
  let out = String(text ?? "").replace(/\s+/g, " ").trim();
  for (const [re, replacement] of TYPO_FIXES) {
    out = out.replace(re, replacement);
  }
  return out;
}

export function contextualizeTopicSummary(input: {
  topicText?: string;
  fullText?: string;
  goalLabel?: string;
  currentActivity?: string;
  screenThought?: string;
}): { title: string; subtitle?: string } {
  const rawMain = normalizePromptTypos(input.fullText || input.topicText || "");
  const cleanedMain = rawMain
    .replace(LEAD_FILLER_RE, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(?:^|\s)(?:~|\/)[\w.\-~/@%+]+\/([\w.-]+)/g, " $1")
    .replace(/\s+/g, " ")
    .trim();

  // Build contextual headline if the raw phrase is conversational or noisy.
  let title = normalizePromptTypos(input.topicText || cleanedMain);
  if (cleanedMain) {
    const words = cleanedMain.split(/\s+/).filter(Boolean);
    const firstWord = words[0] ?? "";
    const startsWithGerund = /^(?:Fixing|Building|Improving|Investigating|Updating|Making|Protecting|Restoring|Redesigning|Checking|Installing)\b/i.test(firstWord);
    const matchedVerb = ACTION_VERB_MAP.find(([re]) => re.test(cleanedMain))?.[1];
    if (!startsWithGerund && matchedVerb && words.length >= 3) {
      const subjectWords = words
        .filter((w) => !/^(?:the|a|an|that|this|it|is|was|are|were|and|nothing|got|done|to|for|of|in|on)$/i.test(w))
        .slice(0, 4);
      if (subjectWords.length >= 2) {
        title = `${matchedVerb} ${subjectWords.join(" ")}`;
      }
    } else if (words.length > 5) {
      title = words.slice(0, 5).join(" ");
    } else if (!startsWithGerund && words.length >= 2) {
      title = cleanedMain;
    }
  }
  if (title) {
    title = title.charAt(0).toUpperCase() + title.slice(1);
  }

  // Build non-technical 2nd-line subtitle with real context.
  const candidates = [
    input.screenThought ? normalizePromptTypos(input.screenThought) : undefined,
    input.goalLabel ? normalizePromptTypos(input.goalLabel) : undefined,
    input.currentActivity ? normalizePromptTypos(input.currentActivity) : undefined,
    cleanedMain && cleanedMain.toLowerCase() !== title.toLowerCase() ? cleanedMain : undefined,
  ];
  const subtitle = candidates.find(
    (c) =>
      c &&
      c.length >= 6 &&
      c.toLowerCase() !== title.toLowerCase() &&
      !/^(?:ready|current activity not|no (?:task|goal)|nothing asked|now not captured|just a command prompt|idle|waiting|working)/i.test(c),
  );

  return { title, subtitle };
}
