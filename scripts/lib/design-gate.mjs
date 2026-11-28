// Design gate (Noam 1 Nov 2026: "you must force yourself with a gate to use impeccable design on any design", "with a gate"; files AND pictures).
// A design file change or a generated design picture is refused unless the Impeccable skill was loaded in this same session.
// A PostToolUse hook on the Skill tool records the load; a PreToolUse hook checks it. Off: TERMFLEET_DESIGN_GATE=off.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { relativeLinks } from '../build-mockup.mjs';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const MARKER = process.env.TERMFLEET_DESIGN_MARKER || path.join(homedir(), '.local/share/termfleet/design-skill.json');
export const MAX_AGE_MS = 4 * 60 * 60_000;
const REPO = process.env.TERMFLEET_PLAN_REPO || '/media/endlessblink/data/my-projects/ai-development/devops/termfleet';

const DESIGN_FILE = [
  /\.(css|scss|sass|less|html?|svg|pen|fig)$/i,
  /(^|\/)termcontrol\/app\//,
  /(^|\/)termcontrol\/trial-chat\/[^/]+\.(tsx|ts|css)$/,
  /(^|\/)docs\/design\//,
  /(^|\/)src\/(components|styles)\//,
];
const IMAGE_TOOL = /(^|__)(generate_image|images_generate|images_generate_svg|generate_image_batch|images_restyle|images_reimagine|images_variations)$/i;
// Only a command that RUNS an image tool counts: the tool name must start the command or follow ; && | (or a new line), never merely be mentioned in text.
const IMAGE_COMMAND = /(^|[;&|]\s*|\n\s*)(?:[A-Za-z_]+=\S+\s+)*(?:\S*\/)?(codex-image|seedream|gpt-image|qwen-image)(\s|$)/i;

export const isDesignFile = (file) => !!file && DESIGN_FILE.some((re) => re.test(String(file)));

export function recordSkill(payload, { marker = MARKER, now = Date.now() } = {}) {
  const tool = payload?.tool_name || payload?.toolName || '';
  const skill = String(payload?.tool_input?.skill || payload?.toolInput?.skill || '');
  if (tool !== 'Skill' || !/(^|:)impeccable$/i.test(skill)) return false;
  mkdirSync(path.dirname(marker), { recursive: true });
  writeFileSync(marker, JSON.stringify({ at: now, session: payload?.session_id || null, skill }));
  return true;
}

export function loadedThisSession(session, { marker = MARKER, now = Date.now() } = {}) {
  try {
    const m = JSON.parse(readFileSync(marker, 'utf8'));
    return Number.isFinite(m.at) && now - m.at < MAX_AGE_MS && (!session || !m.session || m.session === session);
  } catch { return false; }
}

/** What this call is: 'file' (a design file), 'picture' (a generated design picture) or null (not design). */
export function designKind(payload) {
  const tool = payload?.tool_name || payload?.toolName || '';
  const input = payload?.tool_input || payload?.toolInput || {};
  if (IMAGE_TOOL.test(tool)) return 'picture';
  if (tool === 'Bash' && IMAGE_COMMAND.test(String(input.command || ''))) return 'picture';
  if (/^(Edit|Write|MultiEdit|NotebookEdit|mcp__lean-ctx__ctx_patch|apply_patch)$/.test(tool)) {
    const file = input.file_path || input.notebook_path || input.path || '';
    if (isDesignFile(file)) {
      // Only this repo's design files and the design folder; generated artifacts in temp folders are not the product.
      const f = path.resolve(String(file));
      if (/\/(node_modules|dist|\.cache)\//.test(f) || f.startsWith('/tmp/')) return null;
      return 'file';
    }
  }
  return null;
}

/** A design page written into the repo must open the same from any path: no relative style or picture links (build it with scripts/build-mockup.mjs). */
export function selfContainedProblem(payload) {
  const tool = payload?.tool_name || payload?.toolName || '';
  const input = payload?.tool_input || payload?.toolInput || {};
  const file = String(input.file_path || input.path || '');
  if (tool !== 'Write' || !/\.html?$/i.test(file) || !/(^|\/)docs\/design\//.test(file) || /\.src\.html$/i.test(file)) return null;
  const links = relativeLinks(String(input.content || ''));
  return links.length ? links : null;
}

// Noam 1 Nov: "always need to see mockups". A visible change to the app's screens needs an approval marker: a mockup file that exists and his own
// verified words approving it (written by `termfleet-plan design-approved <mockup> --owner-words <id>`), valid 24 hours.
export const APPROVAL = process.env.TERMFLEET_DESIGN_APPROVAL || path.join(homedir(), '.local/share/termfleet/design-approved.json');
const APP_SCREEN = /(^|\/)termcontrol\/(app\/[^/]+\.(mjs|html)|trial-chat\/[^/]+\.(tsx|ts|css))$/;
export function needsMockup(payload) {
  const tool = payload?.tool_name || payload?.toolName || '';
  const input = payload?.tool_input || payload?.toolInput || {};
  return /^(Edit|Write|MultiEdit|mcp__lean-ctx__ctx_patch|apply_patch)$/.test(tool) && APP_SCREEN.test(String(input.file_path || input.path || ''));
}
export function approvedMockup({ approval = APPROVAL, now = Date.now() } = {}) {
  try {
    const a = JSON.parse(readFileSync(approval, 'utf8'));
    return Number.isFinite(a.at) && now - a.at < 24 * 3600_000 && a.words && a.mockup && existsSync(a.mockup) ? a : null;
  } catch { return null; }
}

export function designDecision(payload, opts = {}) {
  if (process.env.TERMFLEET_DESIGN_GATE === 'off') return { allow: true, why: 'off' };
  const kind = designKind(payload);
  if (!kind) return { allow: true, why: 'not design' };
  if (loadedThisSession(payload?.session_id, opts)) {
    const links = selfContainedProblem(payload);
    if (links) return { allow: false, message: `Design gate: this page links ${links.join(', ')} by a relative path, so it shows unstyled or with a broken picture anywhere but your own folder (Noam saw exactly that twice). Write the source outside the repo (or as *.src.html), then run: node scripts/build-mockup.mjs <source> and show only the built standalone file.` };
    if (needsMockup(payload) && !approvedMockup({ approval: opts.approval, now: opts.now })) return { allow: false, message: `Design gate: this changes what Noam sees on the app's screens, and no approved mockup is recorded. Noam: "always need to see mockups". Build the mockup (self-contained, scripts/build-mockup.mjs), show it to him, and after he approves in his own words record it: node scripts/termfleet-plan.mjs design-approved <mockup file> --owner-words <id>.` };
    return { allow: true, why: 'Impeccable loaded' };
  }
  return { allow: false, message: `Design gate: this is a design ${kind === 'picture' ? 'picture' : 'file'} change, and the Impeccable design skill has not been loaded in this session. Noam: "you must force yourself with a gate to use impeccable design on any design". Load it first with the Skill tool (skill: "impeccable"), follow it, then retry. Also talk with Noam about the design direction before building it.` };
}

/** A request id counts as Noam's own words when it is in the request ledger (the same proof the plan's exception command uses). */
export function ledgerHasRequest(id, ledger = process.env.TERMFLEET_LEDGER || path.join(homedir(), '.local/share/termfleet/requirements/ledger.jsonl')) {
  try { return /^R-\d+$/.test(id) && readFileSync(ledger, 'utf8').includes(`"id":"${id}"`); } catch { return false; }
}

/** R-35696: his press on a question card approves a mockup when the card names that mockup and he pressed one of the offered options
 * that is not a refusal. The press is read from the ledger, where only the card's own result (his click) writes it. */
const REFUSAL = /^\s*(?:לא|עצור|ביטול|בטל|no|not|don['’]t|stop|cancel|skip)(?=$|[\s,.;:!?()])/i;
export function cardApproval(id, mockup, { ledger = process.env.TERMFLEET_LEDGER || path.join(homedir(), '.local/share/termfleet/requirements/ledger.jsonl') } = {}) {
  if (!/^R-\d+$/.test(String(id || ''))) return { ok: false, why: 'not a request id' };
  let entry = null;
  try { for (const line of readFileSync(ledger, 'utf8').split('\n')) { if (!line.includes(`"id":"${id}"`)) continue; const e = JSON.parse(line); if (e.e === 'capture' && e.id === id) { entry = e; break; } } } catch { return { ok: false, why: 'the ledger could not be read' }; }
  if (!entry) return { ok: false, why: `${id} is not one of Noam's recorded requests` };
  if (entry.kind !== 'card-press') return { ok: false, why: `${id} is not a press on a question card` };
  const file = String(mockup || ''), base = path.basename(file), rel = file.replace(/^.*?(docs\/design\/)/, '$1');
  if (!base || !(String(entry.question || '').includes(rel) || String(entry.question || '').includes(base))) return { ok: false, why: `the card he answered does not name ${base || 'that mockup'}` };
  if (!Array.isArray(entry.options) || !entry.options.includes(entry.words) || REFUSAL.test(entry.words)) return { ok: false, why: 'the option he pressed does not approve it' };
  return { ok: true, words: entry.words };
}

