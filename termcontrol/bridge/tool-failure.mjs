// S2.56: when a command fails inside an owner-request turn, does the failure put the exact owner return at risk?
// Only if the command could have left a side effect. A failed search or read, or a start the host refused before launching anything, cannot.
// Conservative by construction: anything not recognised as read-only keeps blocking, exactly as before.

const unwrap = (command) => {
  let text = String(command || '').trim();
  for (let i = 0; i < 3; i++) {
    const shell = /^(?:\/bin\/)?(?:ba)?sh -lc (['"])([\s\S]*)\1$/.exec(text);
    if (shell) { text = shell[2].trim(); continue; }
    const lean = /^(?:\S*\/)?lean-ctx -c (['"])([\s\S]*)\1$/.exec(text);
    if (lean) { text = lean[2].trim(); continue; }
    break;
  }
  return text.replace(/\s2>&1\b/g, '').replace(/\s2>\/dev\/null\b/g, '').trim();
};
const SAFE = new Set(['rg', 'grep', 'egrep', 'fgrep', 'cat', 'ls', 'head', 'tail', 'wc', 'stat', 'file', 'pwd', 'date', 'realpath', 'readlink', 'basename', 'dirname', 'diff', 'cmp', 'sort', 'uniq', 'cut', 'tr', 'nl', 'tree', 'du', 'df', 'which', 'echo', 'printf', 'true']);
const GIT_READ = new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'grep', 'blame', 'ls-tree', 'cat-file']);
const TEAM_READ = new Set(['list', 'read', 'help', '--help', 'status', 'whoami', 'wait']);
const ASKS_READ = new Set(['items', 'list', 'show']);

function stageIsReadOnly(stage) {
  const words = stage.trim().split(/\s+/).filter(Boolean);
  const first = (words[0] || '').split('/').pop();
  if (SAFE.has(first)) return true;
  if (first === 'sed') return words.includes('-n') && !words.some((w) => /^-[a-zA-Z]*i/.test(w) || w === '--in-place');
  if (first === 'find') return !words.some((w) => ['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fprint', '-fprintf', '-fls'].includes(w));
  if (first === 'git') return GIT_READ.has(words[1]);
  if (first === 'termfleet-team') return TEAM_READ.has(words[1]) || (words[1] === 'start' && words.includes('--help'));
  if (first === 'termfleet-asks') return ASKS_READ.has(words[1]);
  return false;
}

/** 'start' = a termfleet-team start (judge it by what the host recorded), 'readonly' = cannot have changed anything, 'unknown' = keep blocking. */
export function failedToolKind(command) {
  const text = unwrap(command);
  // Quoted text (a search pattern with | or ;) is data, not shell syntax: judge the command on its skeleton.
  const skeleton = text.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, 'Q');
  if (!skeleton || /[;&`<>\n]|\$\(|\|\|/.test(skeleton)) return 'unknown';
  const stages = skeleton.split('|');
  if (stages.length === 1 && /^termfleet-team\s+start(\s|$)/.test(skeleton) && !/--help\b/.test(text)) return 'start';
  return stages.every(stageIsReadOnly) ? 'readonly' : 'unknown';
}
