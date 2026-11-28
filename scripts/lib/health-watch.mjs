const M = 60_000;
/** Pure: what is wrong right now? Facts in, a list of {key,title,body} out. The caller notifies once per key and resets when the key clears. */
export function judge({ now, bridgeActive, bridgeHeartbeatAt, pendingOps = [], browserUnits = 0, browserProcs = 0, planDrift = null, ledgerShadow = null, helperLinks = null }) {
  const problems = [];
  for (const bot of helperLinks?.bots || []) for (const eventId of bot.lost || []) {
    problems.push({ key: `helper-result:${JSON.stringify([bot.id, eventId])}`, title: 'TermControl: a helper result has not reached its bot',
      body: `A recorded pending result for ${bot.bot} remains undelivered while its current dispatch is eligible.` });
  }
  if (!bridgeActive) problems.push({ key: 'bridge-down', title: 'TermControl: the chat bridge is down', body: 'Your bots cannot answer and nothing updates you.' });
  else if (!Number.isFinite(bridgeHeartbeatAt) || now - bridgeHeartbeatAt > 3 * M) problems.push({ key: 'bridge-silent', title: 'TermControl: the bridge is running but its self-check went silent', body: 'Its health check has not reported for over 3 minutes.' });
  // S2.35: an unsettled operation, delivery or not, holds only a repeat of itself (same action on the same item); nothing else stops.
  const stuck = pendingOps.filter((o) => o.kind !== 'delivery' && now - Number(o.at) > 2 * M);
  const stuckDeliveries = pendingOps.filter((o) => o.kind === 'delivery' && now - Number(o.at) > 30 * M);
  if (stuckDeliveries.length) problems.push({ key: 'stuck-delivery', title: 'TermControl: a delivery was cut off and never confirmed', body: `${stuckDeliveries.length} delivery(ies) (first ${String(stuckDeliveries[0].id).slice(0, 8)}) are unconfirmed and will not be re-sent; everything else keeps running.` });
  if (stuck.length) problems.push({ key: 'stuck-operation', title: 'TermControl: an automatic action did not finish cleanly', body: `${stuck.length} automatic action(s) (first ${String(stuck[0].id).slice(0, 8)}) have no known result and will not be repeated; everything else keeps running.` });
  if (browserUnits > 1 || browserProcs > 150) problems.push({ key: 'browser-buildup', title: 'TermControl: bot browsers are building up', body: `${browserUnits} browser service(s) with ${browserProcs} processes (normal: 1 service, about 20 processes).` });
  if (planDrift?.drift) problems.push({ key: 'plan-drift', title: 'TermControl: the plan file was edited by hand', body: `It no longer matches the task database (${planDrift.firstDifference}). Use plan-door, or import --force to adopt the edit.` });
  if (ledgerShadow && Math.abs(ledgerShadow.ledger - ledgerShadow.db) > 100) problems.push({ key: 'ledger-shadow-drift', title: 'TermControl: the task database fell out of step with the requests ledger', body: `Ledger ${ledgerShadow.ledger} events, database ${ledgerShadow.db}.` });
  return problems;
}

/** A problem is announced only when two runs in a row see it, once; clears reset it. state = { pending: keys seen last run, announced: keys already announced }. */
export function settle(state, problems, { unsure = [] } = {}) {
  // E-27 (R-36387): a run that cannot tell (`unsure` key prefixes: a bridge restart hides the helper links) is not a run that saw the
  // problem gone. Its marks stay, so the same fact coming back into view is never announced twice.
  const blind = (k) => unsure.some((prefix) => k.startsWith(prefix));
  const keys = problems.map((p) => p.key);
  const notify = problems.filter((p) => state.pending.includes(p.key) && !state.announced.includes(p.key));
  const pending = [...new Set([...keys, ...state.pending.filter(blind)])];
  return { notify, state: { pending, announced: state.announced.filter((k) => keys.includes(k) || blind(k)).concat(notify.map((n) => n.key)) } };
}
