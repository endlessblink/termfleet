// S2.60 (Manager Agent 3/9): System-held "Where we stand" status record.
// Answers done / running / waiting / blocked + nextStep instantly without waking any helper.

export function buildWhereWeStand({ panes = [], openWork = [], pendingQuestions = [], now = Date.now() } = {}) {
  const done = [];
  const running = [];
  const waiting = [];
  const blocked = [];

  for (const p of Array.isArray(panes) ? panes : []) {
    const label = p?.profile?.name || p?.title || p?.project || p?.id || 'terminal';
    if (p?.alive === false || ['exited', 'ended', 'completed', 'finished'].includes(p?.turn)) {
      done.push({ id: p.id, label });
    } else if (p?.attention || p?.turn === 'waiting') {
      waiting.push({ id: p.id, label, who: 'noam', reason: 'waiting for answer or approval' });
    } else if (p?.stalledForMs > 0 || p?.inputReach?.ok === false || p?.unreachable) {
      blocked.push({ id: p.id, label, reason: p?.inputReach?.reason || p?.unreachableReason || 'stalled or unreachable' });
    } else if (p?.producing === true || p?.turn === 'working') {
      running.push({ id: p.id, label, runningMs: p?.workingSince ? Math.max(0, now - Number(p.workingSince)) : 0 });
    }
  }

  for (const q of Array.isArray(pendingQuestions) ? pendingQuestions : []) {
    waiting.push({ id: q.id || 'question', label: String(q.text || 'Open question').slice(0, 100), who: 'noam', reason: 'open question' });
  }

  for (const w of Array.isArray(openWork) ? openWork : []) {
    if (w?.status === 'done') done.push({ id: w.id, label: String(w.words || w.id).slice(0, 100) });
    else if (w?.status === 'blocked') blocked.push({ id: w.id, label: String(w.words || w.id).slice(0, 100), reason: 'blocked work item' });
  }

  const nextStep = blocked.length
    ? `Unblock: ${blocked[0].label} (${blocked[0].reason})`
    : waiting.length
      ? `Waiting on Noam: ${waiting[0].label}`
      : running.length
        ? `Running ${running.length} active helper${running.length === 1 ? '' : 's'} (${running[0].label})`
        : 'All active work is idle or finished.';

  return {
    generatedAt: new Date(now).toISOString(),
    done,
    running,
    waiting,
    blocked,
    nextStep,
  };
}
