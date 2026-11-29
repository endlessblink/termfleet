// S2.126, S2.90, S2.127 — Single source of truth for terminal state, clean headlines,
// and readable phone terminal presentation (docs/design/phone-terminals-2026-11-29/final-*.html).

const PLACEHOLDER_HEADLINE_RE = /^(?:prompt submitted|starting\.{0,3}|working\.{0,3}|idle|waiting|terminal|unknown)$/i;

const UNREACHABLE_STATE_SET = new Set(['hosted', 'replaced', 'absent']);
const EXITED_TURN_SET = new Set(['exited', 'ended', 'crashed', 'completed', 'finished']);

export function isPlaceholderHeadline(value) {
  const s = String(value || '').replace(/\s+/g, ' ').trim();
  return !s || PLACEHOLDER_HEADLINE_RE.test(s);
}

/**
 * Truthful terminal state priority:
 * 1. True bridge/daemon disconnect -> 'unknown'
 * 2. Sleeping -> 'sleeping'
 * 3. Needs user input / waiting -> 'needs-you'
 * 4. Finished / exited -> 'exited' (NEVER 'unknown' for a finished helper — S2.90)
 * 5. Actively working / producing -> 'working' (NEVER 'unknown' while working — S2.126 R-37383)
 * 6. Stalled -> 'stalled'
 * 7. Unreachable / stopped helper -> 'stopped' (NEVER silently idle or 'Connection unknown' — S2.126 R-37381)
 * 8. Unconfirmed process / turn -> 'unknown'
 * 9. Otherwise -> 'idle'
 */
export function resolveTerminalState(p) {
  if (!p || p.connection === 'unavailable') return 'unknown';
  if (p.sleeping) return 'sleeping';
  if (p.attention || p.turn === 'waiting') return 'needs-you';
  if (p.alive === false || EXITED_TURN_SET.has(String(p.turn || ''))) return 'exited';
  if (p.producing === true || p.turn === 'working') return p.stalledForMs ? 'stalled' : 'working';
  if (p.stalledForMs) return 'stalled';
  const presenceState = p.providerPresence?.state;
  const reachBlocked = p.unreachable === true
    || p.inputReach?.ok === false
    || (p.provider && p.provider !== 'shell' && presenceState && UNREACHABLE_STATE_SET.has(presenceState));
  if (reachBlocked || p.stoppedReason) return 'stopped';
  if (p.processState === 'unknown' || p.alive === null || p.turn === 'unknown') return 'unknown';
  return 'idle';
}

export function terminalStopReason(p, ui = (en) => en) {
  if (!p) return '';
  if (p.stoppedReason && typeof p.stoppedReason === 'string') return p.stoppedReason;
  if (p.inputReach?.ok === false && p.inputReach.reason) return p.inputReach.reason;
  if (p.unreachableReason) return p.unreachableReason;
  const st = p.providerPresence?.state;
  if (st === 'absent') return ui('No agent process is running in this terminal.', 'אין תהליך סוכן פעיל בטרמינל הזה.');
  if (st === 'replaced') return ui('This terminal now runs a different conversation.', 'בטרמינל הזה רצה עכשיו שיחה אחרת.');
  if (st === 'hosted') return ui('This helper cannot be reached directly right now.', 'אי אפשר לפנות לעוזר הזה ישירות כרגע.');
  return '';
}

export function cleanTerminalHeadline(p, projectLabelFn = (x) => String(x || 'Agent'), ui = (en) => en) {
  const session = p?.sessionAuthority ? p.sessionViewV2 : null;
  const candidates = [
    p?.profile?.name,
    p?.title,
    p?.name,
    session?.task?.label,
    session?.now?.label,
    p?.task,
  ];
  const projectName = projectLabelFn(p?.project);
  for (const raw of candidates) {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean || isPlaceholderHeadline(clean)) continue;
    if (clean === p?.project || clean === projectName) continue;
    return clean;
  }
  return projectName || ui('Agent', 'סוכן');
}

export function terminalStatusPresentation(p, ui = (en) => en, stallAgeFn = (ms) => `${Math.round(ms / 60000)}m`) {
  const state = resolveTerminalState(p);
  const reason = terminalStopReason(p, ui);
  switch (state) {
    case 'working':
      return { state, kind: 'working', tone: 'work', label: ui('Working', 'עובד'), reason: '' };
    case 'stalled':
      return {
        state,
        kind: 'stalled',
        tone: 'stop',
        label: p?.stalledForMs
          ? ui(`No activity ${stallAgeFn(p.stalledForMs)}`, `ללא פעילות ${stallAgeFn(p.stalledForMs)}`)
          : ui('Stalled', 'תקוע'),
        reason: ui('No recent progress — check the screen.', 'אין התקדמות לאחרונה — בדוק את המסך.'),
      };
    case 'needs-you':
      return { state, kind: 'needs-you', tone: 'need', label: ui('Needs you', 'מחכה לך'), reason: '' };
    case 'stopped':
      return {
        state,
        kind: 'stopped',
        tone: 'stop',
        label: ui('Stopped', 'עצר'),
        reason: reason || ui('The helper stopped and needs attention.', 'העוזר עצר ודורש התייחסות.'),
      };
    case 'exited':
      return { state, kind: 'exited', tone: 'idle', label: ui('Finished', 'הסתיים'), reason: '' };
    case 'sleeping':
      return { state, kind: 'sleeping', tone: 'idle', label: ui('Sleeping', 'ישן'), reason: '' };
    case 'unknown':
      return {
        state,
        kind: 'unknown',
        tone: 'unk',
        label: ui('Status unclear', 'המצב לא ברור'),
        reason: ui('Live connection is unavailable right now.', 'החיבור החי לא זמין כרגע.'),
      };
    default:
      return { state: 'idle', kind: 'idle', tone: 'idle', label: ui('Idle', 'פנוי'), reason: '' };
  }
}

export const phoneTerminalCss = `
/* S2.126 / S2.127 — Compact phone terminal header, truthful state banners, and readable chat text */
.agentstatus .state-pill{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:500;padding:2px 8px;border-radius:999px;border:1px solid var(--line)}
.agentstatus .state-pill.work{color:#7aa2a0;border-color:rgba(122,162,160,.35)}
.agentstatus .state-pill.stop{color:#d99090;border-color:#5a3a3a;background:#211a19}
.agentstatus .state-pill.need{color:#e0a458;border-color:rgba(224,164,88,.4)}
.agentstatus .state-pill.unk{color:var(--muted);border-style:dashed}
.agentstatus .state-reason{font-size:12.5px;color:var(--muted)}
@media (max-width: 720px){
  .chat-head, header.chat-top{padding:6px 10px !important;gap:8px !important;min-height:48px !important}
  .chat-head .title, header.chat-top h1, header.chat-top h2{font-size:15.5px !important;line-height:1.3 !important;margin:0 !important}
  .agentstatus{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:4px 12px 6px;font-size:12.5px}
  .msg .body, .chat-feed .msg, .room-feed .msg{font-size:16.5px !important;line-height:1.7 !important}
  .pane{padding:10px 12px !important;gap:10px !important}
  .pane .project{font-size:15.5px !important;line-height:1.35 !important}
  .pane .task{font-size:13.5px !important;line-height:1.4 !important}
}
`;
