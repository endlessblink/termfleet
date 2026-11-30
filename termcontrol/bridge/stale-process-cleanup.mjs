// S2.28 & S2.30: Safe stale bot-browser and stuck-scan detector/cleaner.
// NEVER touches live terminals, PTY daemons, user shells, or active coding agents.

const PROTECTED_RE = /\b(?:terminal-workspace|termfleet-daemon|codex|claude|opencode|bash|zsh|fish|sshd|systemd|node .*server\.mjs)\b/i;
const STALE_BOT_BROWSER_RE = /(?:playwright|chromium|chrome).*--(?:isolated|user-data-dir=.*(?:termcontrol|bot-browser|playwright))/i;
const STALE_SCAN_RE = /\b(?:find \/\S*|du -[a-z]* \/\S*|rg .* --no-ignore)/i;

export function findStaleBotProcesses(rows = [], { minAgeSec = 1800 } = {}) {
  const candidates = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const pid = Number(row?.pid);
    const etimeSec = Number(row?.etimeSec || 0);
    const cmd = String(row?.command || '');
    if (!Number.isSafeInteger(pid) || pid <= 1 || !cmd) continue;
    if (PROTECTED_RE.test(cmd)) continue;
    if (etimeSec < minAgeSec) continue;
    if (STALE_BOT_BROWSER_RE.test(cmd)) {
      candidates.push({ pid, kind: 'bot-browser', etimeSec, command: cmd.slice(0, 140) });
    } else if (STALE_SCAN_RE.test(cmd)) {
      candidates.push({ pid, kind: 'stale-scan', etimeSec, command: cmd.slice(0, 140) });
    }
  }
  return candidates;
}

export function cleanStaleBotProcesses(rows = [], { minAgeSec = 1800, dryRun = true, killFn = (pid) => process.kill(pid, 'SIGTERM') } = {}) {
  const candidates = findStaleBotProcesses(rows, { minAgeSec });
  const stopped = [];
  if (!dryRun) {
    for (const c of candidates) {
      try {
        killFn(c.pid);
        stopped.push(c.pid);
      } catch {
        /* already exited or permission denied */
      }
    }
  }
  return { dryRun, candidates, stopped };
}
