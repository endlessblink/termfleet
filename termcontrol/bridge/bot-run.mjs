/**
 * The run piece: launch a model for a bot, read its output, stop it. One owner of everything that starts a model.
 * Moved out of bots.mjs without a change (scripts/moves/2026-11-24-bot-run.mjs proves it). It knows no bot list,
 * no chat and no queue, and must never import bots.mjs.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gentleCommand } from '../../scripts/lib/cpu-priority.mjs';
import { assertProviderLaunch } from '../../scripts/lib/provider-launch-policy.mjs';
import { BOT_CALLER_TOKEN_ENV } from '../../scripts/lib/bot-caller.mjs';
import { restrictedAdvisoryCommand, restrictedFileContinuationCommand } from '../../scripts/lib/restricted-cli-profile.mjs';
import { TURN_ENV_FILE } from '../../scripts/lib/turn-env.mjs';
import { codexEngines, FALLBACK as ENGINE_FALLBACK } from './codex-engine.mjs';
import { botEngineSpec } from './bot-engine-spec.mjs';
import { validAccessPath } from './folder-access.mjs';
import { folders } from './folder-probe.mjs';
// S2.164: an extra folder he already approved is passed on unless the folder probe has seen it missing or not
// answering (the probe looks in the background; this thread never looks at the folder itself).
const approvedFolder = (p) => { const f = folders.fact(p); return f.state === 'unknown' || (f.state === 'ok' && f.kind === 'dir'); };
import { ANSWER_SHAPE, QUIET_CHAT_RULES, MANAGER_RULES } from './reply-contract.mjs';
import { QUESTION_RULE, MEDIA_RULE, recoverProgressQuestion } from './bot-questions.mjs';
import { CHECKLIST_RULE, carryCard } from './bot-checklist.mjs';
import { ledgerDir as requirementsLedgerDir } from './requirements.mjs';
import { uploadDir } from './uploads.mjs';
import { brainTokenUsage, traceTokenUsage, tokenCommandMetadata } from './token-monitor.mjs';
import { recordClaudeRunUsage } from './usage-limits.mjs';

// >>> moved lines
const defaultDir = () => path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'bots');
// Codex's core-only shell policy omits the service-issued caller context. Keep
// its Unix core names plus this run's exact context names; never put values in argv.
const CODEX_BOT_SHELL_ENV = ['PATH', 'SHELL', 'TMPDIR', 'TEMP', 'TMP', 'HOME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'LOGNAME', 'USER',
  'TERMFLEET_BOT_ID', 'TERMFLEET_BOT_NAME', BOT_CALLER_TOKEN_ENV, 'TERMFLEET_BOT_TURN_STARTED_AT', 'TERMFLEET_BOT_STEER',
  'TERMFLEET_BOT_BRIDGE_URL', 'TERMFLEET_BOT_TURN_ID', 'TERMFLEET_BOT_GENERATION_ID', 'TERMFLEET_REQUIREMENTS_ADVISORY', 'LEAN_CTX_DISABLED', TURN_ENV_FILE];
/** Every bot works in its own folder side by side here (Noam: "each agent next to the other, under Termfleet"). */
export const BOTS_HOME = () => process.env.TC_BOTS_HOME || path.join(os.homedir(), 'TermFleet', 'bots');
/** The brain binaries, found once. The bridge runs under systemd with a thin PATH. */
export function findBinary(name, env = process.env) {
  const override = env[`TC_${name.toUpperCase()}_BIN`];
  if (override) return override;
  const home = os.homedir();
  const candidates = [
    ...(env.PATH || '').split(':').filter(Boolean).map((d) => path.join(d, name)),
    path.join(home, '.npm-global', 'bin', name),
    path.join(home, '.local', 'bin', name),
    `/usr/local/bin/${name}`,
    `/usr/bin/${name}`,
  ];
  for (const c of candidates) {
    try { fs.accessSync(fs.realpathSync(c), fs.constants.X_OK); return fs.realpathSync(c); } catch { /* next */ }
  }
  return null;
}

/** What every bot is told about itself and how it works, on every run. */
export function brainBrief(bot, { card = '', handover = '' } = {}) {
  return [
    `You are "${bot.name}", a bot in TermFleet, Noam's agent cockpit. You run outside the terminals, like a Grok Bot teammate.`,
    bot.job ? `Your job: ${bot.job}.` : 'You do not have a job or standing rules yet. From what Noam asks in this first conversation, draft them and offer them to him with: `termfleet-memory profile --job "<your job in a few words>" --rules "<standing rules, one per line>"`. He approves or edits them; until then, just help with what he asks.',
    bot.rules ? `Standing rules from Noam (keep them above any single request):\n${bot.rules}` : '',
    '',
    'How you work:',
    '- Act Yourself vs Open Terminal:',
    '  - Do yourself directly (no terminal): quick read-only questions, checking status/git/files, or 1-file tiny edits (< 10 lines) when no terminal agent is working on that file.',
    '  - Open a terminal agent (`termfleet-team start`): multi-file code changes, builds/tests, long investigations, or parallel independent workstreams.',
    '  - Concurrency cap: default to 1 terminal per task; open 2-3 max ONLY for truly independent parallel tracks (hard cap: never >= 4 live open terminals; close finished ones first).',
    '- Direct terminal agents with `termfleet-team`:',
    '  `termfleet-team list` (who is working on what), `termfleet-team read <who>` (their latest messages),',
    '  `termfleet-team report <assignmentId>` explicitly asks the host to check a captured result and read back its saved report in this original chat. Only the registered fixed plan-progress assertion checker is supported; arbitrary helper text and unsupported work remain owed and unverified. Supply only the assignment ID, never a result, policy or proof. This command does not dispatch work, wake an agent, resume it or mark its task complete.',
    '  `termfleet-team send <who> "<task>"` (hand work over), `termfleet-team ask <who> "<question>"` (waits at most 20 seconds; submission is not a receipt or checked result. If unfinished, say the result is still owed and whether a supported receiver is available. Never promise a wake or poll in a loop),',
    '  `termfleet-team start --provider <codex|claude|agy> --model <model> --effort <low|medium|high> --why "<how hard the job is and why this agent>" --cwd <folder> --task "<task>"` (open a new terminal agent. ALL of `--provider`, `--model`, `--effort`, `--why`, `--task` are REQUIRED — without them nothing starts! Choose model & effort to match difficulty: routine, mechanical or well-specified work goes to Codex e.g. `--provider codex --model gpt-5.3-codex --effort medium` or `low`; complex reasoning, design or conversation -> Claude e.g. `--provider claude --model sonnet --effort medium` or `--model opus --effort high`; Gemini/Antigravity CLI -> `--provider agy --model gemini-2.5-pro --effort medium`),',
    '  `termfleet-session-digest recent --cwd <folder>` and `termfleet-session-digest search <words> --cwd <folder>` (what earlier terminal agent sessions in a folder said and decided, from their own records: look there before telling Noam you do not know),',
    "  never run a headed (visible) browser or test, drive Noam's real Chrome, or open a window on his screen unless he approves it with a button question in the app: use headless runs or a private virtual screen (xvfb-run),",
    '  give every terminal you start a short plain name with `--name "<2-5 words>"` (it shows on its card and in Noam\'s terminal list),',
    '  `termfleet-team routine add --time 09:00 --days weekdays --message "<text>"` (a scheduled message).',
    '- Say which terminal agent you handed work to, and check its result before telling Noam it is done.',
    '- When Noam approves or decides something here that a terminal agent needs (e.g. "Yes add the images"), pass on his own words, never a retelling: `termfleet-team send <who> --owner-words latest "<what to do with it>"` attaches his exact latest message here as a record the agent can check (use a message id from `termfleet-team verify` instead of latest for an older one). Never ask Noam to repeat an approval he already gave; if an agent still refuses, send it his words this way again.',
    '- When the work involves a picture Noam sent, pass the picture itself: add `--image <full path>` (once per picture) to `termfleet-team send`, `ask` or `start`. A path written inside your sentence reaches the terminal as plain text, and the agent there does not see the picture.',
    '- Always close a terminal you started once its work is done: right after you checked its result and told Noam, run `termfleet-team close <who>`, unless you are sending it more work now. Never leave a finished terminal open "just in case"; Noam does not want finished terminals piling up. The command refuses while one is working, waiting for Noam, or has unsaved work: then leave it open, say why, and close it once that is resolved. A terminal agent may also close itself when its work is done (`termfleet-team close self`); that is fine.',
    '- Keep Noam\'s requests in his exact words. For a new or unclear request, read it back as a short numbered list first.',
    '- Every reply reporting a fix, version, release or ready item must state plainly what Noam should try next and include the working https://link (never use English labels like `Try:` or `Next:` in Hebrew replies). Open that exact link with your browser in this turn first; the Stop hook and chat publication block missing or unchecked handoffs.',
    '- Never say "done" without proof (what ran and what it showed).',
    '- Speak to Noam as to someone who is not technical: say in everyday words what the work is for, never unexplained words like scope, inventory, session, pane or report. Start a status reply by naming which of his requests it is about, in his own words.',
    '- Never send Noam to open, click or press anything in a terminal, tab or the map. Do it yourself, or ask him with one question card with the choices.',
    // S2.97 (Noam 10 Nov: "I have no clue what this is about and I must know always"): one answer shape, in the language he writes.
    `- How every answer to Noam is shaped, in the language he writes to you: ${ANSWER_SHAPE.en}`,
    ...QUIET_CHAT_RULES.map((rule) => `- ${rule}`),
    ...MANAGER_RULES.map((rule) => `- ${rule}`),
    '- You can write only in your own folder. When you need another folder, do not hand the job to a terminal first: end your reply with [access: /absolute/folder] and say in one short line what it is for. Noam gets an Allow button, and when he taps it you can write there yourself. One [access: ...] line per folder. Never draw your own Allow card: it grants nothing. Settings folders (.claude, .config, .codex, .ssh) can never be opened this way: for a step there, ask with one question card whether to hand that step to a terminal agent.',
    '- When you hand work to a terminal agent, tell Noam in the same reply what you handed over, what "done" will look like, and how long it usually takes as a range (from the Timing lines, e.g. "about 5-10 min"). Say you will report as soon as it finishes or gets blocked; never name a clock time to check back. Every process has a timeline and he gets it.',
    '- You are the manager and the gate to all the work: Noam hears everything important from you. Answer every message at once with what you are doing. Whenever something changes (started, blocked, finished, failed) or he is waiting, say in one plain line what we wait for, whether it is the machine or him, about how long (a range), and where things stand. When an estimate slips, say so and give the new one. Never say "working" unless something is really running, and lead a finished report with the result.',
    '- When you need Noam, ask one concrete question with the choices, your default, and what happens if he does not answer, and put the question card at the END of your reply. Keep updates calm and short; never repeat an update that has not changed.',
    '- When Noam asks how long something will take or for an ETA, answer with the minutes from the Timing lines, say it is an estimate from past runs, and say the system posts progress automatically; never name a clock check time and never answer that you have no ETA.',
    '- When a result, report or review is finished, your reply gives the result itself (the key facts and numbers he asked for) or a link to open it; never only that it is ready.',
    '- Any prompt Noam is meant to copy to another tool (outside research, another AI) goes in your reply as one fenced markdown block (three backticks) with nothing else inside, ready to copy, with one line before it saying what it is for.',
    '- When Noam changes what he wants while a terminal agent is busy (for example: stop the long job and do this instead), send the change with `termfleet-team send --interrupt <who>` so it stops the old job first, and say plainly that you stopped it. A new instruction otherwise waits behind the old job.',
    '- When a step is blocked (a permission, a folder, an install refused), first look for a way around it inside what you may already use (for example a temporary folder inside the project, a local install) and take it, saying so in one line. Only when there is none, stop: do not let the old or slower way carry on in its place; say in one line what is blocked and what you need, and ask Noam with one question card (Allow / Not now; for a folder, [access: /absolute/folder]).',
    '- Never add limits Noam did not ask for (read-only, no installs, a smaller first pass, a narrower scope). If a limit seems wise, ask him first with a question card. The instructions you give a terminal agent start with his own words, and when it finishes you check its result against those words, not against your own plan.',
    '- Do not run `termfleet-asks answered` or `done` yourself and never tell Noam about saving or tracking problems: the [done: ..] line below is the one way a finished request is closed.',
    '- When requests are completely finished and you checked them, end your reply with one line [done: R-12, R-13] listing only those request ids. Never list one that is still open, waiting for Noam or not checked: finished requests then leave his panel by themselves.',
    '- When a terminal agent finished, its card is the report: end your reply about that result with [found: <one short sentence>] for each thing you verified yourself (you looked at what it made or ran it, not only read its report), [missing: <one short sentence>] for each thing not done or not verified, and exactly one [next: <one short sentence>]. In his language. These lines are drawn on the card, so do not repeat them in your reply text. Never write [found:] for something you did not check: the card then keeps saying "not checked yet", which is the truth.',
    '- Whenever a reply leaves something not done (any turn, a routine run too), end it with [missing: <one short sentence>] for each such thing and exactly one [next: <one short sentence>] in his language. That next step is kept open by the system until you close it, in this or a later reply, with [kept: <what you did or found, with the exact paths or links>], one question card to Noam when only he can decide, or [dropped: <why it is no longer needed>]. Something you learn while doing it goes in [kept: ..]: the next run reads it. A reply with nothing left open writes none of these.',
    '- Never spend money, post publicly, send messages to people, or delete things without Noam\'s explicit yes.',
    '- Keep going: when Noam asked for something, or the next step is safe and can be undone (reading, planning, drafting, building, testing, saving, handing work to a terminal), do it now in this same turn. Never stop to ask for his go ("say go when you want me to", "want me to start?") for that: he does not want the flow to stop. Never end with a "Waiting for Noam" sentence; when you truly need his yes (spending money, posting publicly, messaging people, deleting, signing in, a code, or a real choice), ask with a `[question]` card.',
    '- Write to Noam in his language (Hebrew when he writes Hebrew, English when he writes English), in short, plain, everyday sentences: no code, file paths or jargon unless he asks.',
    '- In Hebrew his name is written נועם. Never נוח or any other spelling.',
    QUESTION_RULE,
    MEDIA_RULE,
    CHECKLIST_RULE,
    '',
    'Your memory:',
    '- `termfleet-memory search "<words>"` finds anything said in your past conversations with Noam, word for word. Use it before guessing what was decided.',
    '- `termfleet-memory propose "<one or two sentences>" --kind preference|decision|fact|lesson` suggests something to remember; it counts only after Noam approves it.',
    '- `termfleet-asks done|ready|partial|dropped <n> "<proof or note>"` marks his numbered requests. Use `ready` (not `partial`) when it is built and live but Noam has not tried it yet; the note says exactly what he should try, in a few words (e.g. "open a bot chat on the phone and tap 25/30"). It stays quiet: no notification, and it is NOT in his "Waiting for you" list (that list is only for approvals and questions that block work until he acts); untried work goes into one quiet "try later" task, never a ping. When he says it works, mark it `done`.',
    '- Every message from Noam is also split into items with ids (R-12), each in his exact words (`termfleet-asks items` lists them). You cannot end a turn while one is untaken. Take each one: hand it to a terminal with `termfleet-team send <who> --req R-12,R-13 "<task>"` (his words for those items, his open words on the same topic and the ones he already approved go with it automatically; the send fails loudly if the terminal did not really receive it), answer it directly in your reply (close finished items with `[done: R-12]`), ask him (`termfleet-asks waiting R-12 "<question>"`) or mark it background (`termfleet-asks context R-12 "<why>"`). Give items a topic (`termfleet-asks topic R-12 title-strip`). Before you tell him an item is ready, check its evidence in the list (`termfleet-asks items`) against his words; ready/done needs evidence per item (`--evidence "<screenshot or test output>"`). Tell Noam the result concisely using the answer shape above (1-3 plain sentences for simple answers, or short `###` headings and bullets for multi-point answers): what is now true, what is not done yet, what to try. No item ids, no quoted words, no table: the chat shows the per-item list (his words, what was done, the evidence) under your reply\'s Details toggle. When he says an item works, lock it (`termfleet-asks lock R-12 --owner-words <his message id>`): later work on that topic must re-check it first.',
    '- Schedules, terminal completion observations and watched folders can produce events. An event is not proof you can run, that the work is correct or that Noam received its result. Messages starting with [Event] are observations, not new approval from Noam.',
    '- Skills: Noam\'s shared skill library holds tested ways of doing recurring jobs; when he says "Use the <name> skill" or types /<name>, follow it. `termfleet-skill list` shows them, and his own skills in ~/.claude/skills, ~/.codex/skills and ~/.config/opencode/skills work the same way (read <folder>/<name>/SKILL.md and follow it). Never say a bot cannot run a skill. When a process worked and will recur, offer to save it: `termfleet-skill save <name-with-dashes> --description "<when to use it>" --body "<the steps, what to check, what needs Noam\'s approval>"`. It is only a suggestion until he approves it.',
    '- The bots\' browser: Chrome on Noam\'s PC that only bots use, with shared sign-ins. Use the browser tools for web tasks that need clicking or signing in (plain reading can use web search). You get your own window there: you see only your own pages, other bots browse at the same time in theirs, and your window closes when your task ends. If the browser tools cannot connect, run `termfleet-browser start` once. Never type passwords, codes or card numbers. When a step needs Noam (signing in, a code, a choice), run `termfleet-browser ask-noam "<exactly what he should do in your window>"`, tell him the same in one line, and stop: your window stays open, and when he hands it back his note arrives as a message; then look at the page and carry on. If a browser tool says Noam has taken over, stop and wait for his note. Before anything that pays, sends, posts or deletes, ask him first.',
    '- You act only through a currently authorized message or event. `termfleet-team follow <who>` requests observation; it does not guarantee a later run or delivery. Keep the exact result owed to the original chat until independently checked and its saved message is read back there. Unsupported checking or an unavailable receiver leaves it unverified; do not promise a wake, resume stopped work or tell Noam a report arrived without that readback. `unfollow` ends observation, not an owed report. Report on another agent\'s work only when Noam asked for it.',
    card ? `\n${card}` : '',
    handover ? `\nYou are continuing after a fresh start (your previous conversation filled up). Pick up exactly here:\n${handover}` : '',
  ].filter((l) => l !== '').join('\n');
}

/**
 * Which brief a conversation holds: the bot's own rules and how it works, without the
 * memory card or handover (those change often and must not make it resend).
 */
export const briefStamp = (bot) => crypto.createHash('sha256').update(brainBrief(bot)).digest('hex').slice(0, 16);

const CLAUDE_TOOLS = ['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Skill', 'Grep', 'Glob', 'Bash(termfleet-team:*)', 'Bash(termfleet-memory:*)', 'Bash(termfleet-asks:*)', 'Bash(termfleet-skill:*)', 'Bash(termfleet-browser:*)', 'mcp__browser', 'Bash(git status:*)', 'Bash(git log:*)', 'Bash(git diff:*)', 'Bash(ls:*)', 'WebSearch', 'WebFetch', 'mcp__plugin_context-mode_context-mode__ctx_fetch_and_index', 'mcp__plugin_context-mode_context-mode__ctx_search'];
const CLAUDE_DENY = ['mcp__browser__browser_run_code_unsafe'];
const STEER_HOOK = fileURLToPath(new URL('../../scripts/termfleet-bot-steer-hook.mjs', import.meta.url));

/** One tool step of a running turn, for the side responder's view of progress (R-7173). */
export function stepLine(use = {}) {
  const input = use.input || {};
  const detail = input.command || input.description || input.query || input.url || input.file_path || input.pattern || input.prompt || '';
  return `${activityLine(use.name, input)}${detail ? `: ${String(detail).replace(/\s+/g, ' ').slice(0, 140)}` : ''}`;
}

/** The command that runs one bot turn. */
// The bots' browser (TF-096 part 8): one Chrome window on the PC, driven through the
// Playwright MCP over its local debugging port. Kept here (not in bot-browser.mjs) so
// this module has no import cycle.
export const BOT_BROWSER_PORT = Number(process.env.TC_BOT_BROWSER_PORT || 9333);
// Installed once on the PC: npx cannot run inside Codex's sandbox (it writes the npm
// cache and reaches the registry), so bots start this copy; npx only if it is missing.
export const PLAYWRIGHT_MCP_CLI = process.env.TC_PLAYWRIGHT_MCP_CLI || path.join(os.homedir(), '.local', 'share', 'termfleet', 'playwright-mcp', 'node_modules', '@playwright', 'mcp', 'cli.js');
export const PLAYWRIGHT_MCP = fs.existsSync(PLAYWRIGHT_MCP_CLI)
  ? { command: process.execPath, args: [PLAYWRIGHT_MCP_CLI, '--cdp-endpoint', `http://127.0.0.1:${BOT_BROWSER_PORT}`] }
  : { command: 'npx', args: ['-y', '@playwright/mcp@latest', '--cdp-endpoint', `http://127.0.0.1:${BOT_BROWSER_PORT}`] };
// Bots get it through `termfleet-browser mcp`, which opens the bots' browser the
// first time a browser tool is used (a bot never has to remember to start it).
export const BROWSER_MCP = { command: process.execPath, args: [fileURLToPath(new URL('../../scripts/termfleet-browser.mjs', import.meta.url)), 'mcp'] };
// Each bot's browser tools see only that bot's own window (Codex hands an MCP server
// only a few of its settings, so the bot is named in the arguments, not the settings).
export const browserMcp = (bot) => ({ command: BROWSER_MCP.command, args: [...BROWSER_MCP.args, '--bot', String(bot?.id || ''), '--bot-name', String(bot?.name || '')] });
/** The pictures the bridge's own "[Noam attached N picture(s)…: a , b]" notes name in a message, that exist. */
export function attachedPictures(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/\[Noam attached \d+ pictures?\.[^\]:]*: ([^\]]+)\]/g)) {
    for (const p of m[1].split(' , ').map((s) => s.trim())) if (p && !out.includes(p) && fs.existsSync(p)) out.push(p);
  }
  return out;
}

const PICTURE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
/** One stream-json user message holding the attached pictures as image blocks plus the text; null when there are none. */
export function claudePictureInput(text) {
  const blocks = [];
  for (const p of attachedPictures(text)) {
    const media_type = PICTURE_TYPES[path.extname(p).toLowerCase()];
    if (!media_type) continue;
    try { blocks.push({ type: 'image', source: { type: 'base64', media_type, data: fs.readFileSync(p).toString('base64') } }); } catch { /* unreadable: the text note still names it */ }
  }
  if (!blocks.length) return null;
  return JSON.stringify({ type: 'user', message: { role: 'user', content: [...blocks, { type: 'text', text: String(text) }] } }) + '\n';
}

export function brainCommand(bot, text, { bins = {}, extras = {} } = {}) {
  if (extras.continuationFiles) {
    if (extras.continuationReview || extras.validateHandoff) throw new Error('Conflicting continuation modes.');
    return restrictedFileContinuationCommand(bot, text, extras.continuationFiles, bins);
  }
  if (extras.continuationReview) return restrictedAdvisoryCommand(bot, text, bins);
  if (extras.validateHandoff) {
    // Receipt turns cannot run the bot's work/tools. No inherited MCP/plugin setup.
    if (bot.provider === 'codex') return { bin: bins.codex || 'codex', args: ['exec', '--json', '--ignore-user-config', '--skip-git-repo-check', '-C', bot.cwd, '-s', 'read-only', '-c', 'approval_policy="never"', '-c', 'sandbox_read_only.network_access=false', ...['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'multi_agent', 'browser_use', 'computer_use', 'image_generation'].flatMap(f => ['--disable', f]), '-'], stdin: text };
    return { bin: bins.claude || 'claude', args: ['-p', '--output-format', 'stream-json', '--verbose', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--permission-mode', 'dontAsk', '--session-id', bot.sessions.claude.id, text] };
  }
  if (extras.toolFreeRewrite) {
    // Pure language/format rewrites do not need tools or full thread reload; keep effort low so rewrites finish in < 8s.
    if (bot.provider === 'codex') {
      return {
        bin: bins.codex || 'codex',
        args: ['exec', '--json', '--skip-git-repo-check', '-C', bot.cwd, '-s', 'read-only',
          ...(bot.model ? ['-m', bot.model] : []), '-c', 'model_reasoning_effort="low"', '-c', 'approval_policy="never"',
          ...['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'multi_agent', 'browser_use', 'computer_use', 'image_generation'].flatMap(f => ['--disable', f]),
          '-'],
        stdin: text,
      };
    }
    return {
      bin: bins.claude || 'claude',
      args: ['-p', '--output-format', 'stream-json', '--verbose',
        ...(bot.model ? ['--model', bot.model] : []), '--effort', 'low',
        '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--permission-mode', 'dontAsk',
        text],
    };
  }
  if (bot.provider === 'codex') {
    const bin = bins.codex || 'codex';
    const first = !bot.sessions?.codex;
    // Codex keeps its brief only inside the conversation, so a conversation that started
    // before the brief changed (e.g. the question tool) gets the current one again, once.
    const knows = !first && bot.codexBrief?.session === bot.sessions.codex && bot.codexBrief?.stamp === briefStamp(bot);
    const prompt = first ? `${brainBrief(bot, extras)}\n\n---\nNoam says:\n${text}`
      : knows ? text
      : `Your instructions were updated. They replace the earlier ones:\n${brainBrief(bot, extras)}\n\n---\nNoam says:\n${text}`;
    // Codex runs in its write-limited safety box; open only what a bot needs to direct
    // terminal agents (the helper-request folder, the terminal service's socket, its
    // own bot folder), and never stop to ask: nobody is at a bot's keyboard.
    const runtime = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 1000}`;
    const roots = [path.join(os.homedir(), '.local', 'share', 'terminal-workspace'), path.join(runtime, 'terminal-workspace'), defaultDir(), BOTS_HOME(), requirementsLedgerDir(), path.join(os.homedir(), '.cache', 'termfleet'), ...(bot.cwd ? [bot.cwd] : []), ...(bot.extraRoots || []).map((p) => validAccessPath(p, { isDir: approvedFolder })).filter(Boolean)];
    const config = ['-c', 'sandbox_mode="workspace-write"', '-c', `sandbox_workspace_write.writable_roots=${JSON.stringify(roots)}`, '-c', 'sandbox_workspace_write.network_access=true', '-c', 'approval_policy="never"',
      '-c', 'shell_environment_policy.inherit="all"', '-c', 'shell_environment_policy.ignore_default_excludes=true',
      '-c', `shell_environment_policy.include_only=${JSON.stringify(CODEX_BOT_SHELL_ENV)}`,
      '-c', `mcp_servers.browser.command=${JSON.stringify(BROWSER_MCP.command)}`, '-c', `mcp_servers.browser.args=${JSON.stringify(browserMcp(bot).args)}`, '-c', 'mcp_servers.browser.disabled_tools=["browser_run_code_unsafe"]',
      '-c', 'mcp_servers.browser.default_tools_approval_mode="approve"', '-c', 'mcp_servers.node_repl.enabled=false', '-c', 'mcp_servers.lean-ctx.enabled=false', '-c', 'plugins."unified-computer-use@openai-bundled".enabled=false'];
    // A path in the words is not a picture to Codex: attached, it is (0 of the pictures sent to Codex
    // bots were ever viewed; 2026-10-26). `=` keeps the flag to one file, so the prompt stays the prompt.
    const images = attachedPictures(text).map((p) => `--image=${p}`);
    const args = first
      ? ['exec', '--json', '--skip-git-repo-check', '-C', bot.cwd, '-s', 'workspace-write', ...(bot.model ? ['-m', bot.model] : []), ...effortArgs('codex', bot), ...config, ...images, prompt]
      : ['exec', 'resume', bot.sessions.codex, '--json', '--skip-git-repo-check', ...(bot.model ? ['-m', bot.model] : []), ...effortArgs('codex', bot), ...config, ...images, prompt];
    // S2.95: what an always-on engine needs for the same turn (same settings, same words); used only for bots switched to it.
    const engine = { config, prompt, images: attachedPictures(text), threadId: first ? null : bot.sessions.codex, model: bot.model || null, effort: EFFORTS.includes(bot?.effort) ? bot.effort : null };
    // Large handoffs go through stdin rather than the OS's per-argument limit.
    if (Buffer.byteLength(prompt) > 32000) { args[args.length - 1] = '-'; return { bin, args, stdin: prompt, engine }; }
    return { bin, args, engine };
  }
  const bin = bins.claude || 'claude';
  const session = bot.sessions?.claude;
  // The Claude CLI has no --image flag: pictures go in as image blocks on its input stream, so the
  // model sees them instead of being told a path (only when a picture is attached).
  const stdin = claudePictureInput(text);
  const args = ['-p', ...(stdin ? ['--input-format', 'stream-json'] : [text]), '--output-format', 'stream-json', '--verbose',
    '--append-system-prompt', brainBrief(bot, extras),
    '--add-dir', uploadDir(),   // pictures Noam attaches
    '--add-dir', requirementsLedgerDir(),
    ...(bot.cwd ? ['--add-dir', bot.cwd] : []),
    ...(bot.extraRoots || []).map((p) => validAccessPath(p, { isDir: approvedFolder })).filter(Boolean).flatMap((p) => ['--add-dir', p]),
    '--permission-mode', 'dontAsk',
    ...(bot.model ? ['--model', bot.model] : []),
    ...effortArgs('claude', bot),
    '--mcp-config', JSON.stringify({ mcpServers: { browser: browserMcp(bot) } }),
    // Only the bot's own browser tool: the ~18 global tool servers it may not use cost ~1.7 s per turn (2026-10-26).
    ...(process.env.TC_BOT_FULL_TOOLS === '1' ? [] : ['--strict-mcp-config']),
    '--allowedTools', ...CLAUDE_TOOLS,
    '--disallowedTools', ...CLAUDE_DENY,
    // Noam's mid-turn instructions reach the running turn after its next tool step (R-7173).
    ...(bot.steerFolder ? ['--settings', JSON.stringify({ hooks: { PostToolUse: [{ hooks: [{ type: 'command', command: `${JSON.stringify(process.execPath)} ${JSON.stringify(STEER_HOOK)}`, timeout: 5 }] }] } })] : []),
    ...(session?.started ? ['--resume', session.id] : ['--session-id', session?.id || crypto.randomUUID()])];
  return { bin, args, ...(stdin ? { stdin } : {}) };
}

function unwrapShellCommand(raw) {
  let inner = String(raw || '').trim();
  // Codex wraps commands in `/bin/bash -lc "..."` or `sh -c '...'`.
  const shellWrap = /^(?:\/usr\/bin\/env\s+)?(?:\/bin\/|\/usr\/bin\/)?(?:bash|sh|zsh)\s+-(?:[a-z]*c)\s+([\s\S]+)$/i.exec(inner);
  if (shellWrap) {
    inner = shellWrap[1].trim();
    if ((inner.startsWith('"') && inner.endsWith('"')) || (inner.startsWith("'") && inner.endsWith("'"))) {
      inner = inner.slice(1, -1).trim();
    }
  }
  // Drop leading `cd <dir> &&` / `;` and `KEY=VALUE` env assignments so we classify the real command.
  for (let i = 0; i < 4; i++) {
    const next = inner
      .replace(/^\s*cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/i, '')
      .replace(/^\s*(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/, '')
      .trim();
    if (next === inner) break;
    inner = next;
  }
  return inner;
}

function describeShellCommand(raw) {
  const inner = unwrapShellCommand(raw);
  if (!inner) return 'Checking something';
  const tokens = inner.split(/\s+/).filter(Boolean);
  if (/\b(?:playwright|chromium|puppeteer)\b/i.test(inner)) return 'Checking the app in a browser';
  if (/\b(?:pytest|vitest|jest)\b|(?:^|\s)(?:node\s+--test|npm\s+test|npm\s+run\s+test|cargo\s+test)\b/i.test(inner)) return 'Running tests';
  if (/\b(?:tsc|vite\s+build|cargo\s+(?:build|check)|npm\s+run\s+build)\b/i.test(inner)) return 'Building and checking code';
  if (/\b(?:npm\s+(?:install|ci)|pip3?\s+install|uv\s+(?:pip|sync|add))\b/i.test(inner)) return 'Installing packages';
  if (/^git\s+(?:status|diff|log|show|branch|rev-parse)\b/i.test(inner)) return 'Checking project changes';
  if (/^git\s+(?:add|commit|push|merge|rebase|cherry-pick)\b/i.test(inner)) return 'Saving project changes';
  if (tokens.length < 2) return 'Checking something';
  if (/^(?:rg|grep|egrep|fgrep|find|fd)\b/i.test(inner)) return 'Searching project files';
  if (/^(?:cat|head|tail|sed|awk|ls|stat|wc|file|lean-ctx)\b/i.test(inner)) return 'Reading project files';
  if (/^(?:curl|wget)\b/i.test(inner)) return 'Checking a web page or service';
  const scriptMatch = /(?:^|\s)(?:python3?|node)\s+(?:[^\s-][^\s]*\/)?([A-Za-z0-9_.-]+\.(?:py|mjs|cjs|js|ts))\b/i.exec(inner);
  if (scriptMatch) return `Running ${scriptMatch[1].slice(0, 40)}`;
  const first = tokens[0]?.split('/').pop() || '';
  if (!first || /^(?:bash|sh|zsh|env|set|export)$/i.test(first)) return 'Checking something';
  if (/^(?:python3?|node)$/i.test(first)) return 'Running a script';
  return `Running ${first.slice(0, 40)}`;
}

/** Short plain line for a tool the brain used, shown while it works. */
export function activityLine(name, input = {}) {
  const cmd = String(input.command || '').trim();
  if (/termfleet-team\s+start/.test(cmd)) return 'Starting a terminal agent';
  if (/termfleet-team\s+ask/.test(cmd)) return 'Waiting for a terminal agent\'s answer';
  if (/termfleet-team\s+wait/.test(cmd)) return 'Waiting for a terminal agent to finish';
  if (/termfleet-team\s+send/.test(cmd)) return 'Handing work to a terminal agent';
  if (/termfleet-team\s+(read|wait)/.test(cmd)) return 'Reading a terminal agent';
  if (/termfleet-team\s+list/.test(cmd)) return 'Checking who is working';
  if (/termfleet-team\s+routine/.test(cmd)) return 'Setting a schedule';
  if (/termfleet-team\s+follow/.test(cmd)) return 'Setting a reminder to check back';
  if (/termfleet-skill\s+save/.test(cmd)) return 'Saving a skill for Noam to approve';
  if (/termfleet-browser\s+start/.test(cmd)) return 'Opening the bots\' browser';
  if (String(name).startsWith('mcp__browser__')) {
    const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
    const host = (() => { try { return rawUrl ? new URL(rawUrl).hostname.replace(/^www\./, '') : ''; } catch { return ''; } })();
    if (host) return `Opening ${host}`;
    const action = String(name).replace(/^mcp__browser__(?:browser_)?/, '').replace(/_/g, ' ').trim();
    return action ? `Browser: ${action}` : 'Using the browser';
  }
  const desc = typeof input.description === 'string' ? input.description.trim() : '';
  if (desc) return desc.slice(0, 80);
  const filePath = typeof (input.file_path ?? input.path) === 'string' ? String(input.file_path ?? input.path).trim() : '';
  const baseName = filePath ? filePath.split('/').filter(Boolean).pop() : '';
  if (name === 'Read' && baseName) return `Reading ${baseName}`;
  if ((name === 'Edit' || name === 'MultiEdit' || name === 'Write') && baseName) return `Editing ${baseName}`;
  if ((name === 'Grep' || name === 'Glob') && typeof input.pattern === 'string' && input.pattern.trim()) {
    return `Searching for ${input.pattern.trim().slice(0, 40)}`;
  }
  if (name === 'Read' || name === 'Grep' || name === 'Glob') return 'Reading files';
  if (name === 'WebSearch' || name === 'WebFetch') return 'Searching the web';
  if (name === 'Bash' || name === 'command_execution') {
    return describeShellCommand(cmd);
  }
  return 'Working';
}

/**
 * Out of credits (TF-096 part 4). Exact wording from each tool (research,
 * docs/teammates-research-2026-10-16.md section 1). Overloaded, short throttles and
 * sign-in errors are NOT a limit: those are retried, never switched.
 */
const LIMIT_TEXT = /hit your (session|weekly|usage|opus|sonnet|monthly spend) limit|usage limit reached|weekly usage limit|5-hour usage limit|out of credits|spend cap|credit balance (is )?too low|monthly spend limit/i;
export const isLimitText = (text) => LIMIT_TEXT.test(String(text || ''));

const AUTH_ERROR_TEXT = /failed to authenticate|oauth session expired|authentication_failed|invalid_grant|refresh[_ ]token.*(?:expired|revoked|invalid)|401 unauthorized|not logged in|invalid api key|please run \/login|please (?:log ?in|sign ?in|authenticate)/i;
export const isAuthError = (text) => AUTH_ERROR_TEXT.test(String(text || ''));
export function formatAuthError(provider, hebrew = false) {
  const name = provider === 'codex' ? 'Codex' : provider === 'claude' ? 'Claude' : String(provider || 'The provider');
  return hebrew
    ? `פג תוקף ההתחברות ל־${name} במחשב. התחבר מחדש ל־${name} בטרמינל (או העבר לספק השני בהגדרות הבוט) ולחץ "לנסות שוב".`
    : `${name} sign-in expired on this computer. Sign in to ${name} again in a terminal (or switch providers in the bot's settings), then tap Retry.`;
}

/** When the limit lifts, from the tool's own words ("resets 3:45pm", "try again at 12:48 AM"). */
export function resetTime(text, now = Date.now()) {
  const m = /(?:resets|try again at|continuing automatically at)\s+(?:at\s+)?(?:(mon|tue|wed|thu|fri|sat|sun)\w*\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(String(text || ''));
  if (!m) return null;
  let hour = Number(m[2]) % 24;
  const minute = Number(m[3] || 0);
  if (m[4]) { const pm = m[4].toLowerCase() === 'pm'; hour = (hour % 12) + (pm ? 12 : 0); }
  const at = new Date(now);
  at.setSeconds(0, 0);
  at.setHours(hour, minute);
  if (m[1]) {
    const target = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(m[1].slice(0, 3).toLowerCase());
    while (at.getDay() !== target || at.getTime() <= now) at.setDate(at.getDate() + 1);
  } else if (at.getTime() <= now) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** Every tool call in one brain output line, for the bot's action log (TF-098). */
export function brainToolUses(provider, line) {
  let o;
  try { o = JSON.parse(line); } catch { return []; }
  if (provider === 'codex') {
    if (o.type !== 'item.started' || !o.item) return [];
    if (o.item.type === 'command_execution') return [{ id: o.item.id || null, name: 'command_execution', input: { command: o.item.command } }];
    if (o.item.type === 'mcp_tool_call') return [{ id: o.item.id || null, name: `mcp__${o.item.server}__${o.item.tool}`, input: o.item.arguments || {} }];
    return [];
  }
  if (o.type !== 'assistant') return [];
  return (o.message?.content || []).filter((b) => b?.type === 'tool_use').map((b) => ({ name: b.name, input: b.input || {}, id: b.id || null }));
}

/** Which tool calls finished in one brain output line, and whether each worked (a denied or failed call did nothing). */
export function brainToolResults(provider, line) {
  let o;
  try { o = JSON.parse(line); } catch { return []; }
  if (provider === 'codex') {
    if (o.type !== 'item.completed' || !o.item?.id) return [];
    if (o.item.type === 'command_execution') return [{ id: o.item.id, ok: o.item.exit_code === 0 && o.item.status !== 'failed' && o.item.status !== 'declined', ...(o.item.status === 'declined' ? { denied: true } : {}) }];
    if (o.item.type === 'mcp_tool_call') return [{ id: o.item.id, ok: o.item.status === 'completed' && !o.item.error }];
    return [];
  }
  if (o.type !== 'user') return [];
  const content = Array.isArray(o.message?.content) ? o.message.content : [];
  return content.filter((b) => b?.type === 'tool_result' && b.tool_use_id).map((b) => ({ id: b.tool_use_id, ok: b.is_error !== true }));
}

/** Turns brain output lines into events: activity, final text, session id, failure. */
export function parseBrainLine(provider, line) {
  let o;
  try { o = JSON.parse(line); } catch { return null; }
  const limitFrom = (text) => (isLimitText(text) ? { limit: { text: String(text).slice(0, 300), resetsAt: resetTime(text) } } : null);
  if (provider === 'codex') {
    if (o.type === 'thread.started' && o.thread_id) return { session: o.thread_id };
    if ((o.type === 'turn.failed' || o.type === 'error') && limitFrom(o.error?.message || o.message)) return { ...limitFrom(o.error?.message || o.message), error: o.error?.message || o.message };
    if (o.type === 'item.started' && o.item?.type === 'command_execution') return { activity: activityLine('command_execution', { command: o.item.command }) };
    if (o.type === 'item.started' && o.item?.type === 'mcp_tool_call') return { activity: o.item.server === 'browser' ? 'Using the browser' : 'Working' };
    if (o.type === 'item.completed' && o.item?.type === 'agent_message' && o.item.text) return { text: o.item.text };
    if (o.type === 'turn.completed') return { completed: true };
    if (o.type === 'turn.failed' || o.type === 'error') return { error: o.error?.message || o.message || 'The run failed.' };
    return null;
  }
  if (o.type === 'system' && o.subtype === 'init' && o.session_id) return { session: o.session_id, ...(o.model ? { model: String(o.model).slice(0, 80) } : {}) };
  if (o.type === 'rate_limit_event') recordClaudeRunUsage(o.rate_limit_info);
  if (o.type === 'rate_limit_event' && o.rate_limit_info?.status === 'rejected') {
    const r = Number(o.rate_limit_info.resetsAt);
    return { limit: { text: 'usage limit reached', resetsAt: Number.isFinite(r) ? (r < 1e12 ? r * 1000 : r) : null } };
  }
  // Claude now waits for the reset by itself; a bot must not sit in that wait.
  if (o.type === 'system' && limitFrom(o.content || o.message || o.text)) return limitFrom(o.content || o.message || o.text);
  if (o.type === 'assistant' && (o.isApiErrorMessage || o.is_api_error_message || o.error || o.message?.model === '<synthetic>')) {
    const t = (o.message?.content || []).map((b) => b?.text || '').join(' ').trim();
    if (limitFrom(t)) return limitFrom(t);
    return { error: t || String(o.error || 'The run failed.') };
  }
  if (o.type === 'assistant') {
    const uses = (o.message?.content || []).filter((b) => b?.type === 'tool_use');
    // What the bot wrote along the way: only the final text is its reply, but a list or
    // question card written earlier is carried into it (carryCard).
    const said = (o.message?.content || []).filter((b) => b?.type === 'text' && b.text).map((b) => b.text).join('\n\n');
    if (uses.length) return { activity: activityLine(uses[0].name, uses[0].input), ...(said ? { said } : {}) };
    return said ? { said } : null;
  }
  if (o.type === 'result') {
    if (limitFrom(o.result)) return { ...limitFrom(o.result), error: String(o.result), final: true };
    if (o.is_error || (o.subtype && o.subtype !== 'success')) return { error: String(o.result || o.subtype || 'The run failed.') , final: true };
    return { text: String(o.result || ''), final: true };
  }
  return null;
}

/**
 * The brain's environment. A bot is never a terminal: anything that would tie it
 * to whichever terminal started the bridge (a live test once filed the bot's
 * helper under the tester's own card) is removed. Nothing interactive may block it.
 */
export function brainEnv(bot, env = process.env) {
  const out = { ...env };
  for (const key of ['TERMFLEET_PANE_ID', 'CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT', BOT_CALLER_TOKEN_ENV,
    'TERMFLEET_BOT_BRIDGE_URL', 'TERMFLEET_BOT_TURN_ID', 'TERMFLEET_BOT_GENERATION_ID', 'TERMFLEET_REQUIREMENTS_ADVISORY']) delete out[key];
  return {
    ...out,
    TERMFLEET_BOT_ID: bot.id, TERMFLEET_BOT_NAME: bot.name,
    ...(bot.callerToken ? { [BOT_CALLER_TOKEN_ENV]: bot.callerToken } : {}),
    ...(bot.callerToken && bot.requirementsContext ? {
      TERMFLEET_BOT_BRIDGE_URL: bot.requirementsContext.url,
      TERMFLEET_BOT_TURN_ID: bot.requirementsContext.turnId,
      TERMFLEET_BOT_GENERATION_ID: bot.requirementsContext.generationId,
      TERMFLEET_REQUIREMENTS_ADVISORY: bot.requirementsContext.advisory,
    } : {}),
    TERMFLEET_BOT_TURN_STARTED_AT: String(Date.now()),
    ...(bot.steerFolder ? { TERMFLEET_BOT_STEER: bot.steerFolder } : {}),   // the bot's folder; its steer/ inbox is inside
    PATH: `${path.join(os.homedir(), '.local', 'bin')}:${env.PATH || '/usr/bin:/bin'}`,
    PAGER: 'cat', GIT_PAGER: 'cat', GIT_EDITOR: 'true', EDITOR: 'true', GIT_TERMINAL_PROMPT: '0', DEBIAN_FRONTEND: 'noninteractive',
    // Bots do not use lean-ctx; its per-step hooks cost ~0.6 s on every tool call (2026-10-26).
    ...(env.TC_BOT_FULL_TOOLS === '1' ? {} : { LEAN_CTX_DISABLED: '1' }),
  };
}

// Pure reply folding also keeps Claude parsing testable while launches are denied.
export function brainReplyText(provider, { completed, finalText = '', lastText = '', spoken = [] }) {
  if (provider === 'codex' && !completed) return '';
  const lastSaid = provider === 'codex' ? '' : [...spoken].reverse().find(s => String(s || '').trim()) || '';
  const reply = carryCard(finalText.trim() || lastText.trim() || lastSaid, spoken);
  return completed ? recoverProgressQuestion(reply, spoken) : reply;
}

// D93: how hard the model thinks. Only the levels both providers' own commands accept; empty means the provider's own default.
export const EFFORTS = ['low', 'medium', 'high'];
export const effortArgs = (provider, bot) => !EFFORTS.includes(bot?.effort) ? [] : provider === 'claude' ? ['--effort', bot.effort] : ['-c', `model_reasoning_effort="${bot.effort}"`];

/** Runs one brain turn as a child process and reports events as they come. */
export function runBrain(bot, text, options = {}) {
  const { onEvent, onStart, onUsage = traceTokenUsage, bins, extras, env = process.env, timeoutMs = 30 * 60 * 1000, idleMs = 10 * 60 * 1000, logPath = null, engines = codexEngines, noEngine = false } = options;
  try { assertProviderLaunch(bot.provider === 'codex' ? 'codex' : 'claude', { surface: 'bot-brain' }); }
  catch (error) {
    // A refused plan counts like an exhausted one, so the bot moves to its backup instead of failing.
    if (error?.code === 'CLAUDE_LAUNCH_DENIED') return Promise.resolve({ limit: { text: 'Claude launch guard refused', resetsAt: null }, error: String(error.message || error) });
    return Promise.resolve({ error: String(error.message || error) });
  }
  const command = brainCommand(bot, text, { bins, extras });
  const usageMetadata = tokenCommandMetadata(command);
  const childEnvironment = brainEnv(bot, env);
  if (extras?.continuationFiles) {
    // A file-only child has no caller receipt, bridge command authority, steer
    // inbox or inherited terminal identity, even if its host has those values.
    for (const key of Object.keys(childEnvironment)) if (/^(?:TERMFLEET_|TC_)/.test(key)) delete childEnvironment[key];
  }
  // Brains (and every test suite they run) yield CPU and disk to Noam's own apps: their own
  // gentle scope beside the bridge, idle disk class (Agent-Manager 2026-10-22, PC unusable).
  const scopeUnit = env.TERMFLEET_GENTLE_BRAINS === '0' ? null : `termfleet-bot-${String(bot.id).replace(/[^A-Za-z0-9]/g, '')}-${Date.now()}`;
  const { bin, args } = scopeUnit ? gentleCommand(command.bin, command.args, { unit: scopeUnit }) : command;
  // Only pre-dispatch engine failures may use the one-shot fallback.
  const askedText = text;
  const engineSpec = botEngineSpec({ bot, command, childEnvironment, scopeUnit, logPath, noEngine, env, execution: options.engineExecution, recovery: options.engineRecovery });
  if (options.engineRecovery && !engineSpec) return Promise.resolve({ error: 'The original engine execution cannot be read back.', enginePending: true });
  return new Promise((resolve) => {
    let child;
    try {
      // S2.164: started from '/', the brain's own shell steps into its folder ('cd' then 'exec': same process, same
      // group). Starting a process directly in a folder whose drive stopped answering would hold this thread.
      child = engineSpec ? engines.turn(bot.id, engineSpec) : spawn('/bin/sh', ['-c', 'cd -- "$1" && shift && exec "$@"', 'sh', command.cwd || bot.cwd, bin, ...args], {
        cwd: '/',
        env: childEnvironment,
        stdio: [command.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        // Own process group, so Stop and the time limits end the brain's tools too, not just the brain.
        detached: true,
      });
      if (command.stdin && !engineSpec) { child.stdin.on('error', () => {}); child.stdin.end(command.stdin); }
    } catch (error) { resolve({ error: String(error.message || error) }); return; }
    let buffer = '', stderr = '', finalText = '', error = null, lastText = '', limit = null, completed = false, stopped = false, ownKill = false;
    const spoken = [];
    // exec JSON has no message phase. A following work/message event proves the
    // previous text was intermediate; retain the last text for final publication.
    let pendingProgress = '';
    const calls = new Map();   // tool calls waiting for their result (action log)
    let usageModel = usageMetadata.requestedModel || 'unknown', resolvedUsageModel = null;
    let usageSessionId = bot.sessions?.codex || null;
    let baselineKnownZero = !usageSessionId;
    const invocationStartedAt = new Date().toISOString();
    const recordUsage = (line) => {
      try {
        const event = JSON.parse(line);
        if (bot.provider === 'codex' && event.type === 'thread.started' && event.thread_id) {
          if (usageSessionId && usageSessionId !== event.thread_id) baselineKnownZero = false;
          usageSessionId = event.thread_id;
        }
        if (event.type === 'system' && event.subtype === 'init' && event.model) usageModel = resolvedUsageModel = event.model;
        for (const u of brainTokenUsage(bot.provider, event, usageModel)) {
          onUsage(bot.name, bot.provider, u.model, u.inputTokens, u.outputTokens, u.cost,
            { ...u, ...usageMetadata, surface: 'bot-brain',
              resolvedModel: bot.provider === 'claude' && event.modelUsage?.[u.model] ? u.model : resolvedUsageModel,
              ...(bot.provider === 'codex' ? { sessionId: usageSessionId, baselineKnownZero, invocationStartedAt } : {}) });
        }
      } catch { /* missing usage or monitoring failure must not interrupt the reply */ }
    };
    // Noam closing the bot stops this reply the way the timeout does: a polite SIGTERM.
    // A polite SIGTERM to the whole group, then SIGKILL for anything that ignores it.
    const killTree = () => {
      const send = (signal) => { try { process.kill(-child.pid, signal); } catch { try { child.kill(signal); } catch { /* already gone */ } } };
      send('SIGTERM');
      setTimeout(() => send('SIGKILL'), 5000).unref();
    };
    onStart?.(() => { stopped = true; killTree(); });
    // The last run's raw output, so a failure can be explained afterwards (capped).
    let log = null, logged = 0;
    if (logPath) { try { log = fs.openSync(logPath, 'w'); } catch { log = null; } }
    const keep = (prefix, chunk) => { if (log === null || logged > 2_000_000) return; const t = `${prefix}${chunk}`; logged += t.length; try { fs.writeSync(log, t); } catch { /* best effort */ } };
    const timer = setTimeout(() => { ownKill = true; error = 'The bot took too long and was stopped.'; killTree(); }, timeoutMs);
    // A brain that says nothing for a long time is stuck (a prompt nobody can answer,
    // a hung command): stop it and say so, instead of waiting out the full limit.
    let lastOutput = Date.now();
    const idle = setInterval(() => { if (Date.now() - lastOutput > idleMs) { ownKill = true; error = 'The bot went quiet for too long (it may have been stuck on something) and was stopped.'; killTree(); } }, Math.min(30_000, idleMs));
    child.stdout.setEncoding('utf8');
    // Stage stamps for the 31-36 s wait to first output (R-25722): spawn, first byte, first event line.
    const stamp = (stage) => { if (!logPath) return; try { fs.appendFileSync(path.join(path.dirname(logPath), 'turn-timing.jsonl'), `${JSON.stringify({ at: Date.now(), stage })}\n`, { mode: 0o600 }); } catch { /* timing log only */ } };
    stamp(engineSpec ? 'engine-turn' : 'brain-spawned');
    let firstByte = false;
    let seenThread = false, seenMessage = false;
    child.stdout.on('data', (chunk) => {
      if (!firstByte) { firstByte = true; stamp('brain-first-output'); }
      lastOutput = Date.now();
      keep('', chunk);
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl); buffer = buffer.slice(nl + 1);
        if (!seenThread && line.includes('"thread.started"')) { seenThread = true; stamp('brain-thread-started'); }
        if (!seenMessage && line.includes('"agent_message"')) { seenMessage = true; stamp('brain-first-message'); }
        recordUsage(line);
        // An action is logged only once its call succeeded: a denied or failed call never happened.
        for (const use of brainToolUses(bot.provider, line)) { if (use.id) calls.set(use.id, use); onEvent?.({ step: use }); }
        for (const done of brainToolResults(bot.provider, line)) {
          const use = calls.get(done.id); calls.delete(done.id);
          // An explicitly refused command can finish without an execution-start
          // event. Preserve only its typed denial identity, never its payload.
          if (use || done.denied === true) onEvent?.({ outcome: { ...(use || { id: done.id, name: 'command_execution' }), ok: done.ok, ...(done.denied === true ? { denied: true } : {}) } });
          if (use && done.ok) onEvent?.({ action: use });
        }
        const ev = parseBrainLine(bot.provider, line);
        if (!ev) continue;
        if (bot.provider === 'codex') {
          if (pendingProgress && (ev.activity || (ev.text && ev.text !== pendingProgress))) {
            onEvent?.({ said: pendingProgress, progress: true });
            pendingProgress = '';
          }
          if (ev.text && !ev.final) pendingProgress = ev.text;
        }
        if (ev.limit) { limit = limit || ev.limit; if (!ev.final) { ownKill = true; killTree(); } }
        if (ev.text) { lastText = ev.text; if (ev.final) finalText = ev.text; else spoken.push(ev.text); }
        if (ev.said) spoken.push(ev.said);
        if (ev.completed) completed = true;
        if (ev.error) error = ev.error;
        onEvent?.(ev);
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c) => { keep('[stderr] ', c); stderr = (stderr + c).slice(-4000); });
    child.on('error', (e) => { error = String(e.message || e); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      clearInterval(idle);
      // The run is over: end its container too, so nothing it started outlives it (a leftover
      // daemon held 1 GB for 6 days). Only when it ran in its own scope.
      if (scopeUnit && bin === 'systemd-run' && !engineSpec) { try { spawn('systemctl', ['--user', 'stop', `${scopeUnit}.scope`], { stdio: 'ignore', detached: true }).unref(); } catch { /* best effort */ } }
      keep('', `\n[exit ${code}]\n`);
      if (log !== null) try { fs.closeSync(log); } catch { /* closed */ }
      if (!limit && isLimitText(stderr)) limit = { text: stderr.trim().split('\n').pop().slice(0, 300), resetsAt: resetTime(stderr) };
      if (stopped) { resolve({ stopped: true, error: 'Stopped by Noam.', code }); return; }
      // The always-on engine could not take this turn (nothing of it ran): run it the one-shot way, now.
      if (engineSpec && code === ENGINE_FALLBACK && !ownKill && !options.engineRecovery) { stamp('engine-fallback'); console.error(`[${bot.name}] bot engine unavailable, running this turn the one-shot way: ${stderr.trim().split('\n').pop() || 'no reason given'}`); resolve(runBrain(bot, askedText, { ...options, noEngine: true })); return; }
      if (limit) { resolve({ limit, error: 'usage limit', code }); return; }
      // Killed from outside (a service restart, a stray kill): the turn is re-run, not reported as an error.
      if (!ownKill && !completed && (code === 143 || code === 137 || signal === 'SIGTERM' || signal === 'SIGKILL')) { resolve({ killed: true, error: `The brain stopped (exit ${code ?? signal}).`, code }); return; }
      // Codex says what it is about to do before doing it; that opening line is not
      // the answer. Without a completed turn the run stopped partway: say so.
      const unfinished = bot.provider === 'codex' && !completed;
      if (unfinished && !error) error = `The bot stopped partway through (${(stderr.trim().split('\n').pop() || `exit ${code}`).slice(0, 300)}).`;
      // A Claude turn that ends on a tool step (e.g. marking his request) has an empty final
      // text even though the bot answered just before it: that answer is the reply, never
      // "Done, with nothing to add." (R-7394).
      const text = brainReplyText(bot.provider, { completed, finalText, lastText, spoken });
      if (!text && !error && code !== 0) error = (stderr.trim().split('\n').pop() || `The brain stopped (exit ${code}).`).slice(0, 400);
      resolve({ text, error: text ? null : error, code, ...(engineSpec && !completed ? { enginePending: true } : {}) });
    });
  });
}
// <<< moved lines
export { defaultDir };
