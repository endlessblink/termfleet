// The links in a bot's chat as GET /api/bot hands them out (moved out of server.mjs for S2.164): saved results
// become /api/bot-artifact links, local pages and pictures become signed /view/ links, stray question tags go.
//
// S2.164 / TF-265: every file and folder these links touch is looked at by the folder-probe helper first, off the
// bridge's thread, with a time limit; the projection then reads only its kept answers. When one of the bot's own
// folders does not answer, the chat gets one plain Hebrew line (a warning row that is not stored) and its links
// stay as written; every other bot and screen keeps working.
import { projectBotArtifacts, learnBotArtifacts } from './bot-artifacts.mjs';
import { rewriteLocalViewLinks, learnViewLinks } from './question-view.mjs';
import { stripStrayQuestionTags } from './bot-questions.mjs';
import { folderNotAnsweringLine, hungBotFolder, learnBotFolders } from './bot-preflight.mjs';
import { folders as sharedFolders } from './folder-probe.mjs';

export async function projectBotViewLinks(botRecord, messages, { folders = sharedFolders, now = Date.now } = {}) {
  const botRoots = [botRecord?.cwd, ...(Array.isArray(botRecord?.extraRoots) ? botRecord.extraRoots : [])].filter(Boolean);
  const texts = messages.filter((m) => typeof m?.text === 'string' && (m.role === 'bot' || m.helperObservation)).map((m) => m.text);
  await Promise.all([
    learnBotFolders(botRecord, { folders }),
    learnBotArtifacts(botRecord, messages, { folders }),
    learnViewLinks(texts, { folders }),
    botRoots.length ? learnViewLinks(texts, { roots: botRoots, folders }) : null,
  ]);
  const projected = projectBotArtifacts(botRecord, messages, { folders }).map((m) => {
    if (m?.helperObservation && typeof m.text === 'string') return { ...m, viewText: rewriteLocalViewLinks(m.text, { folders }) };
    if (m?.role === 'bot' && typeof m.text === 'string') {
      const base = typeof m.renderText === 'string' ? m.renderText : m.text;
      let text = stripStrayQuestionTags(base);
      if (botRoots.length) text = rewriteLocalViewLinks(text, { roots: botRoots, folders });
      if (text !== base) return { ...m, renderText: text };
    }
    return m;
  });
  const hung = botRecord ? hungBotFolder(botRecord, { folders }) : null;
  if (hung) projected.push({ id: 'folder-not-answering', role: 'stuck', at: now(), text: folderNotAnsweringLine(botRecord, hung), transient: true });
  return projected;
}
