import path from 'node:path';
import { codexTrustPrompt, codexFolderTrustPrompt, claudeFolderTrustPrompt } from './delivery.mjs';
import { screenPromptAsk } from './asks.mjs';

const OFF = Object.freeze({ enabled: false, scope: 'all', project: null });
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const canonicalProject = value => typeof value === 'string' && value.startsWith('/')
  && !/[\x00-\x1f\x7f]/.test(value) && path.posix.normalize(value) === value
  && (value === '/' || !value.endsWith('/'));

/** Pure validation only: the writer must accept changes exclusively from the authenticated owner. */
export function normalizeStartupPolicy(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.enabled !== 'boolean'
    || !['all', 'project'].includes(value.scope)) return { ...OFF };
  if (value.scope === 'project') {
    return canonicalProject(value.project)
      ? { enabled: value.enabled, scope: 'project', project: value.project } : { ...OFF };
  }
  return value.project == null ? { enabled: value.enabled, scope: 'all', project: null } : { ...OFF };
}

/** Only the currently open menu is classified; old scrollback cannot supply its title or answer. */
export function startupQuestion(pane, screen) {
  if (!['codex', 'claude'].includes(pane?.provider) || pane.sessionId) return null;
  const menu = screenPromptAsk(pane, screen);
  if (!menu) return null;
  const visible = [menu.title, ...menu.options.map(option => `${option.key}. ${option.label}`)].join('\n');
  if (pane.provider === 'claude') {
    // The installed unnumbered Claude menu needs its own verified input adapter;
    // screenPromptAsk intentionally refuses it instead of inventing a digit.
    if (!/^(?:Do you trust (?:the files in )?this folder|Is this a project you created or one you trust)\?$/.test(menu.title)
      || menu.options.length !== 2) return null;
    const folder = claudeFolderTrustPrompt(visible);
    const yes = menu.options.find(option => option.key === folder?.yesOption);
    const no = menu.options.find(option => option.key === folder?.noOption);
    return yes && /^(?:Yes, proceed|Yes, I trust this folder|Yes, trust)$/.test(yes.label) && no?.label === 'No, exit'
      ? { kind: 'folder-trust', approveKey: folder.yesOption, menu } : null;
  }
  if (menu.title === 'Hooks need review') {
    const hooks = codexTrustPrompt(visible);
    if (hooks?.trustOption && hooks.skipOption && menu.options.length === 3
      && menu.options[0].label === 'Review hooks'
      && menu.options.find(option => option.key === hooks.trustOption)?.label === 'Trust all and continue'
      && /^Continue without trusting(?: \(hooks (?:won't|won’t) run\))?$/.test(menu.options.find(option => option.key === hooks.skipOption)?.label || '')) {
      return { kind: 'hooks-review', approveKey: hooks.trustOption, menu };
    }
  }
  if (/^Trust this folder\?(?:\s|$)/.test(menu.title) && menu.options.length === 2) {
    const folder = codexFolderTrustPrompt(visible);
    if (folder) return { kind: 'folder-trust', approveKey: folder.yesOption, menu };
  }
  return null;
}

/** D22 scope/question decision, NOT dispatch authority. The daemon marker proves a managed
 * TermFleet launch, not whether its initiator was Noam or a parent bot. The caller must still
 * revalidate the exact live process and open question through the guarded input boundary. */
export function startupPolicyDecision(pane, screen, setting) {
  const policy = normalizeStartupPolicy(setting);
  if (!policy.enabled || !nonempty(pane?.id) || !nonempty(pane.runtimeRunId)
    || !['codex', 'claude'].includes(pane.provider) || pane.managedAgentProvider !== pane.provider
    || pane.alive !== true || pane.sleeping === true
    || pane.sessionId || pane.turn === 'working' || pane.producing === true || !canonicalProject(pane.cwd)) return null;
  if (policy.scope === 'project' && policy.project !== pane.cwd) return null;
  const question = startupQuestion(pane, screen);
  return question ? { press: question.approveKey, kind: question.kind, askId: question.menu.id,
    note: 'Noam enabled automatic start answers for this project.' } : null;
}
