// One bounded retry for idempotent reads only. Never replay writes or access failures.
export function botListReader(read = fetch, pause = ms => new Promise(r => setTimeout(r, ms))) {
  let flight;
  async function load() {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await read('/api/bots', { signal: AbortSignal.timeout(4000), cache: 'no-store' });
        if (res.status === 401 || res.status === 403 || res.redirected) return { denied: res };
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.bots) && data.bots.every(bot => bot && typeof bot.id === 'string' && bot.id))
            return { data: {
              ...data,
              groups: Array.isArray(data.groups) ? data.groups.filter(g => g && Array.isArray(g.members)) : [],
              archived: Array.isArray(data.archived) ? data.archived.filter(Boolean) : [],
            } };
        } else if (res.status !== 408 && res.status < 500) return {};
      } catch { /* transport failure or invalid JSON */ }
      if (!attempt) await pause(160);
    }
    return {};
  }
  return () => flight ??= load().finally(() => { flight = null; });
}

export const readBots = botListReader((...args) => fetch(...args));
async function readPart(route, timeout = 8000) {
  try {
    const response = await fetch(route, { signal: AbortSignal.timeout(timeout) });
    if (!response.ok) return { response };
    return { data: await response.json() };
  } catch (error) { return { error }; }
}

export async function fleetReads({ previous, botsTab, failedRead, onLate }) {
  const parts = {};
  const requests = Object.entries({
    r: readPart('/api/panes', 12000),
    rooms: readPart('/api/rooms'),
    waiting: readPart('/api/waiting'),
    folders: readPart('/api/list-folders'),
  }).map(([key, pending]) => pending.then(value => { parts[key] = value; }));
  const complete = Promise.all(requests);
  const {data, denied} = await readBots();
  if (denied) throw failedRead(denied, '/api/bots');
  const bots = data || previous?.bots || null;
  const preferBots = botsTab(bots?.bots?.length || 0);
  if (preferBots) {
    let timer;
    await Promise.race([complete, new Promise(r => { timer = setTimeout(r, 220); })]);
    clearTimeout(timer);
  } else await complete;
  function snapshot() {
    const pane = parts.r;
    for (const [key,part] of Object.entries(parts)) {
      if ([401,403].includes(part.response?.status))
        throw failedRead(part.response, '/api/' + ({r:'panes',folders:'list-folders'}[key] || key));
    }
    const valid = Array.isArray(pane?.data?.panes);
    if (!valid && !preferBots)
      throw pane?.response ? failedRead(pane.response, '/api/panes') :
        pane?.error || new Error('Invalid terminal inventory');
    return {
      bots,
      pendingParts: Object.keys(parts).length < requests.length,
      r: valid ? pane.data : { ...(previous?.r || {panes: [], groups: []}), daemon: false },
      rooms: parts.rooms?.data || previous?.rooms || null,
      waiting: parts.waiting?.data || previous?.waiting || null,
      folders: parts.folders?.data || previous?.folders || null,
    };
  }
  const first = snapshot();
  if (first.pendingParts)
    complete.then(snapshot).then(value => onLate(value), error => onLate(null, error));
  return first;
}
