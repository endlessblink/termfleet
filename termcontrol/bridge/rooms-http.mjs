// Rooms: several agents in one chat (/api/rooms, /api/room). Moved out of server.mjs whole
// (stop-the-bloat rule, Noam 28 Nov 2026), unchanged.
export const AGENT_PROVIDERS = new Set(['claude', 'codex', 'opencode']);

export function createRoomsHttp({ rooms, currentPanes, roomPanes, botMembers, readJson, json }) {
  return async function handleRooms(req, res, url) {
    if (url.pathname === '/api/rooms' && req.method === 'GET') {
      const { panes } = await currentPanes();
      const agents = [...botMembers().map((b) => ({ id: b.id, label: b.name, project: 'bot', provider: 'bot' })), ...panes.filter((p) => AGENT_PROVIDERS.has(p.provider))
        .map((p) => ({ id: p.id, label: p.title || p.name || p.project, project: p.project, provider: p.provider, color: p.color }))];
      return json(res, 200, { rooms: rooms.list(), agents });
    }
    let body;
    try { body = req.method === 'POST' ? await readJson(req) : {}; } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      const panes = await roomPanes();
      const ids = Array.isArray(body.panes) ? body.panes : [];
      const chosen = ids.map((id) => panes.find((p) => p.id === id && (AGENT_PROVIDERS.has(p.provider) || p.provider === 'bot'))).filter(Boolean);
      if (chosen.length !== ids.length) return json(res, 409, { error: 'One of those agents is no longer running. Refresh and pick again.' });
      const result = rooms.create(body.name, chosen);
      return json(res, result.error ? 400 : 200, result.error ? result : { ok: true, room: result.room });
    }
    if (url.pathname === '/api/rooms/delete' && req.method === 'POST') {
      const result = rooms.remove(body.id);
      return json(res, result.error ? 404 : 200, result);
    }
    if (url.pathname === '/api/room' && req.method === 'GET') {
      const room = rooms.get(url.searchParams.get('id'));
      if (!room) return json(res, 404, { error: 'That room no longer exists.' });
      const { panes } = await currentPanes();
      const members = room.members.map((m) => {
        const pane = panes.find((p) => p.id === m.pane);
        return { ...m, alive: Boolean(pane), working: Boolean(pane && (pane.producing || pane.turn === 'working')), waiting: room.pending.some((p) => p.pane === m.pane) };
      });
      return json(res, 200, { room: { id: room.id, name: room.name, members, messages: room.messages.slice(-200) } });
    }
    if (url.pathname === '/api/room/post' && req.method === 'POST') {
      const panes = await roomPanes();
      const result = await rooms.post(body.id, body.text, panes);
      return json(res, result.error ? 400 : 200, result);
    }
    return json(res, 404, { error: 'not found' });
  }
}
