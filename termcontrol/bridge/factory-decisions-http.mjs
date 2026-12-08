import { isLocalRecoveryRequest } from './auth.mjs';
import { sameKey } from './factory-decisions.mjs';

/**
 * Routes for the factory's direct decision cards (see factory-decisions.mjs).
 *
 * Runner side, this machine only, with the factory key, before any sign-in check:
 *   POST /api/factory/decisions            make a card (idempotent on id)
 *   GET  /api/factory/decisions/:id        its state and answer
 *   GET  /api/factory/decisions?state=...  a list
 * Phone side, signed-in owner only:
 *   GET  /api/factory/cards                the cards to draw
 *   POST /api/factory/answer               { id, value, text? } or { id, dismiss: true }
 *
 * Returns true when it answered the request.
 */
export function createFactoryDecisionsHttp({ store, key, readJson, json, currentUser }) {
  const runner = async (req, res, url) => {
    if (!isLocalRecoveryRequest(req, url)) { json(res, 403, { error: 'Only this computer can post factory decisions.' }); return true; }
    if (!sameKey(req.headers['x-termfleet-factory-key'], key())) { json(res, 401, { error: 'Factory key missing or wrong.' }); return true; }
    if (url.pathname === '/api/factory/decisions' && req.method === 'POST') {
      let body;
      try { body = await readJson(req, 16 * 1024); } catch (error) { json(res, error.code || 400, { error: error.message }); return true; }
      const result = store.post(body);
      json(res, result.status, result.body); return true;
    }
    if (url.pathname === '/api/factory/decisions' && req.method === 'GET') {
      const state = url.searchParams.get('state');
      if (state && !['pending', 'answered', 'dismissed'].includes(state)) { json(res, 400, { error: 'state must be pending, answered or dismissed.' }); return true; }
      json(res, 200, { decisions: store.list(state) }); return true;
    }
    const one = /^\/api\/factory\/decisions\/([^/]+)$/.exec(url.pathname);
    if (one && req.method === 'GET') {
      let id;
      try { id = decodeURIComponent(one[1]); } catch { json(res, 400, { error: 'Bad id.' }); return true; }
      const card = store.get(id);
      if (!card) { json(res, 404, { error: 'Unknown decision.' }); return true; }
      json(res, 200, { id: card.id, state: card.state, answer: card.answer || null }); return true;
    }
    json(res, 404, { error: 'not found' }); return true;
  };

  const phone = async (req, res, url) => {
    if (!currentUser(req)) { json(res, 401, { error: 'unauthorised' }); return true; }
    if (url.pathname === '/api/factory/cards' && req.method === 'GET') {
      json(res, 200, { cards: store.cards(), pending: store.pendingCount() }); return true;
    }
    if (url.pathname === '/api/factory/answer' && req.method === 'POST') {
      let body;
      try { body = await readJson(req, 8 * 1024); } catch (error) { json(res, error.code || 400, { error: error.message }); return true; }
      const result = body?.dismiss === true ? store.dismiss(String(body.id || '')) : store.answer(String(body?.id || ''), { value: body?.value, text: body?.text });
      json(res, result.status, result.body); return true;
    }
    json(res, 404, { error: 'not found' }); return true;
  };

  return async (req, res, url) => {
    if (url.pathname === '/api/factory/decisions' || url.pathname.startsWith('/api/factory/decisions/')) return runner(req, res, url);
    if (url.pathname === '/api/factory/cards' || url.pathname === '/api/factory/answer') return phone(req, res, url);
    return false;
  };
}
