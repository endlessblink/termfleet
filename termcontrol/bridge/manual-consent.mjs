import { createHash, randomUUID } from 'node:crypto';

const RULES = 'https://www.reddit.com/r/opensource/about/rules';
const result = (status, code) => ({ status, body: { ok: status === 200, code } });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const empty = value => value === null || (object(value) && Object.keys(value).length === 0);
const requestId = id => typeof id === 'string' ? id.length > 0 && id.length <= 200 : Number.isSafeInteger(id);

function allowedRead(item) {
  if (item.tool === 'browser_session_status' && empty(item.arguments)) return 'Check the browser session status';
  if (item.tool === 'browser_read' && object(item.arguments)
    && Object.keys(item.arguments).length === 1 && item.arguments.url === RULES) return 'Read the opensource subreddit rules';
  return null;
}

/**
 * Dormant adapter for a private Codex app-server connection, NOT a public RPC
 * receiver. Its caller must feed parsed host messages directly from that owned
 * connection and close it on EOF, turn change or process replacement. Never feed
 * it model replies, chat messages, HTTP bodies or third-party MCP messages.
 *
 * Codex 0.164 supports this exact itemId-bound host approval format with
 * features.tool_call_mcp_elicitation=false. Existing production launchers and
 * approval policy are intentionally untouched. Host consent is not a kernel
 * grant, a native consent response, or a reusable screen permission.
 */
export class ManualConsentBridge {
  #owner; #bot; #thread; #turn; #server; #origin; #auth; #send; #now; #ttl;
  #items = new Map(); #pending = new Map(); #seen = new Set(); #closed = false;

  constructor({ ownerId, botId, threadId, turnId, server, origin, authenticate, send, now = Date.now, ttlMs = 60_000 }) {
    if (![ownerId, botId, threadId, turnId, server, origin].every(x => typeof x === 'string' && x.length > 0)
      || typeof authenticate !== 'function' || typeof send !== 'function'
      || !Number.isFinite(ttlMs) || ttlMs < 1 || ttlMs > 120_000 || new URL(origin).origin !== origin)
      throw new TypeError('Provide one owned host connection, owner authenticator and exact origin.');
    this.#owner = ownerId; this.#bot = botId; this.#thread = threadId; this.#turn = turnId;
    this.#server = server; this.#origin = origin; this.#auth = authenticate;
    this.#send = send; this.#now = now; this.#ttl = ttlMs;
  }

  #context(p) { return p?.threadId === this.#thread && p?.turnId === this.#turn; }
  #ownerRequest(req) {
    try { return this.#auth(req)?.id === this.#owner; } catch { return false; }
  }
  async #settle(entry, allow) {
    // Consume before transport I/O. A failed write is uncertain, never retried.
    this.#pending.delete(entry.card.requestId); clearTimeout(entry.timer);
    try {
      await this.#send({ id: entry.rpcId, result: { answers: { [entry.questionId]: { answers: [allow ? 'Allow' : 'Cancel'] } } } });
      return true;
    } catch { return false; }
  }
  #revokeItem(id) {
    this.#items.delete(id);
    for (const entry of this.#pending.values()) if (entry.itemId === id) void this.#settle(entry, false);
  }
  expire() {
    for (const entry of this.#pending.values()) if (this.#now() >= entry.card.expiresAt) void this.#settle(entry, false);
  }
  close() {
    this.#closed = true;
    for (const entry of this.#pending.values()) void this.#settle(entry, false);
    this.#items.clear();
  }

  receive(message) {
    if (this.#closed) return { handled: false, ok: false, code: 'connection-closed' };
    this.expire();
    const p = message?.params;
    if (message?.method === 'turn/completed' && p?.threadId === this.#thread && p?.turn?.id === this.#turn) {
      this.close(); return { handled: true, ok: true };
    }
    if (message?.method === 'item/completed' && this.#context(p)) {
      this.#revokeItem(p.item?.id); return { handled: true, ok: true };
    }
    if (message?.method === 'item/started' && this.#context(p) && p.item?.type === 'mcpToolCall') {
      const item = p.item;
      if (this.#items.has(item.id)) { this.#revokeItem(item.id); return { handled: true, ok: false, code: 'duplicate-item' }; }
      if (this.#items.size >= 64) { this.close(); return { handled: true, ok: false, code: 'too-many-items' }; }
      const action = allowedRead(item);
      if (item.server === this.#server && typeof item.id === 'string' && item.id.length > 0
        && item.status === 'inProgress' && action) {
        this.#items.set(item.id, { id: item.id, tool: item.tool, arguments: JSON.stringify(item.arguments), action, claimed: false });
        return { handled: true, ok: true };
      }
      return { handled: true, ok: false, code: 'outside-read-scope' };
    }
    // Server-supplied elicitation metadata cannot substitute for host identity.
    if (message?.method !== 'item/tool/requestUserInput') return { handled: false, ok: false };
    const item = this.#items.get(p?.itemId), questions = p?.questions;
    if (!this.#context(p) || !item || item.claimed || !requestId(message.id)
      || p.isBlocking !== true || p.autoResolutionMs != null || !Array.isArray(questions) || questions.length !== 1)
      return { handled: true, ok: false, code: 'unbound-host-request' };
    const question = questions[0], questionId = `mcp_tool_call_approval_${item.id}`;
    if (question.id !== questionId || question.isSecret === true || question.isOther === true
      || !Array.isArray(question.options) || !question.options.some(x => x.label === 'Allow')
      || !question.options.some(x => x.label === 'Cancel')) return { handled: true, ok: false, code: 'unsupported-host-form' };
    const rpcKey = JSON.stringify(message.id);
    if (this.#seen.has(rpcKey)) return { handled: true, ok: false, code: 'duplicate-request' };
    if (this.#seen.size >= 64) { this.close(); return { handled: true, ok: false, code: 'too-many-requests' }; }
    this.#seen.add(rpcKey); item.claimed = true;
    const token = randomUUID();
    const binding = createHash('sha256').update(JSON.stringify([
      this.#bot, this.#thread, this.#turn, this.#server, item.id, item.tool, item.arguments, message.id, token,
    ])).digest('hex');
    const card = Object.freeze({ requestId: token, binding, botId: this.#bot, tool: item.tool,
      action: item.action, target: item.tool === 'browser_read' ? RULES : null,
      expiresAt: this.#now() + this.#ttl,
      note: 'This approves this host request once. Native browser consent remains separate.' });
    const entry = { card, rpcId: message.id, itemId: item.id, questionId, timer: null };
    entry.timer = setTimeout(() => { void this.#settle(entry, false); }, this.#ttl);
    entry.timer.unref?.(); this.#pending.set(token, entry);
    return { handled: true, ok: true, card };
  }

  cards(req) {
    if (!this.#ownerRequest(req)) return result(401, 'owner-auth-required');
    if (req.method !== 'GET') return result(405, 'get-required');
    this.expire();
    return { status: 200, body: { ok: true, cards: [...this.#pending.values()].map(x => x.card) } };
  }

  async answer(req, body) {
    if (!this.#ownerRequest(req)) return result(401, 'owner-auth-required');
    if (req.method !== 'POST') return result(405, 'post-required');
    if (req.headers?.origin !== this.#origin) return result(403, 'same-origin-required');
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type'] || '')) return result(415, 'json-required');
    if (!object(body) || Object.keys(body).length !== 3
      || !['requestId', 'binding', 'choice'].every(key => Object.hasOwn(body, key))
      || !['allow', 'deny'].includes(body.choice)) return result(400, 'explicit-button-required');
    this.expire();
    const entry = this.#pending.get(body.requestId);
    if (this.#closed || !entry || entry.card.binding !== body.binding) return result(409, 'request-no-longer-current');
    const sent = await this.#settle(entry, body.choice === 'allow');
    return sent ? result(200, 'host-answer-sent') : result(502, 'host-answer-uncertain');
  }
}

/** Mount only behind the same authenticated owner session as cards()/answer(). */
export function manualConsentPage() {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Browser approval</title><style>body{font:18px system-ui;max-width:34rem;margin:3rem auto;padding:1rem;color:#18212f;background:#f4f6f8}button{font:inherit;padding:.7rem 1.2rem;margin:.5rem .5rem 0 0}article{margin:2rem 0}p{line-height:1.5}</style>
<h1>Browser approval</h1><p id="state">Loading pending requests…</p><main id="cards"></main>
<p>Every native browser consent remains separate. Chat messages cannot approve these requests.</p>
<script type="module">
const state=document.getElementById('state'), root=document.getElementById('cards');
async function load(){
 const res=await fetch('/api/browser-consent',{credentials:'same-origin',cache:'no-store'});
 if(!res.ok){state.textContent='Sign in as the owner to view approvals.';return;}
 const data=await res.json(); root.replaceChildren(); state.textContent=data.cards.length?'Choose for the exact pending request.':'No pending browser approval.';
 for(const card of data.cards){
  const article=document.createElement('article'), title=document.createElement('h2'), note=document.createElement('p');
  title.textContent=card.action; note.textContent=card.note; article.append(title,note);
  if(card.target){const link=document.createElement('a');link.textContent=card.target;link.href=card.target;link.rel='noreferrer';article.append(link);}
  for(const [choice,label] of [['allow','Allow once'],['deny','Deny']]){
   const button=document.createElement('button');button.textContent=label;button.type='button';
   button.addEventListener('click',async()=>{
    article.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{const response=await fetch('/api/browser-consent/answer',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({requestId:card.requestId,binding:card.binding,choice})});
     state.textContent=response.ok?'Your answer was sent for this request.':'The request could not be answered. Nothing will be retried.';
    }catch{state.textContent='Delivery is uncertain. Nothing will be retried.';}
    root.replaceChildren();
   });article.append(button);
  }root.append(article);
 }
}
load().catch(()=>{state.textContent='Approvals are unavailable.';});
</script></html>`;
}
