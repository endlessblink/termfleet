// Additive owner consent view. Fetching or rendering never starts or approves work.
const attempted = new Set();
const dismissed = new Set();
let dialog = null, activeKey = null, polling = false;
const pageStatus = document.querySelector('[data-site-consent-status]');
const status = text => { if (pageStatus) pageStatus.textContent = text; };

function removeDialog() {
  if (dialog?.open) dialog.close();
  dialog?.remove(); dialog = null; activeKey = null;
}

function present(card) {
  const key = `${card.requestId}:${card.binding}`;
  if (activeKey === key || attempted.has(key) || dismissed.has(key)) return;
  removeDialog(); activeKey = key;
  dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', 'Approve one site request');
  dialog.style.cssText = 'max-width:32rem;width:calc(100% - 3rem);box-sizing:border-box;border:1px solid #aab1bb;border-radius:16px;padding:24px;font:18px/1.5 system-ui;color:#18212f;background:#f4f6f8';
  const title = document.createElement('h2'), note = document.createElement('p'), state = document.createElement('p'), buttons = document.createElement('div');
  title.textContent = 'Record a reddit.com access request?';
  note.textContent = 'Your click permits only the host to record this site request. It grants no native browser access and allows no page reads. Native browser consent remains separate.';
  state.setAttribute('role', 'status'); state.textContent = 'Choose for this exact pending request.';
  buttons.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap';
  for (const [choice, label] of [['allow', 'Allow once'], ['deny', 'Deny']]) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
    button.style.cssText = 'font:inherit;padding:10px 18px;min-height:44px';
    button.addEventListener('click', async () => {
      if (attempted.has(key)) return;
      attempted.add(key); buttons.querySelectorAll('button').forEach(item => { item.disabled = true; });
      state.textContent = 'Sending this answer once…';
      try {
        const response = await fetch('/api/browser-consent/answer', { method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000), body: JSON.stringify({ requestId: card.requestId, binding: card.binding, choice }) });
        state.textContent = response.ok ? 'Your answer was sent to the host. No native browser access was granted.' : response.status === 409
          ? 'This request is no longer current. Close this popup. No answer will be retried.'
          : 'The answer was refused or delivery is uncertain. Close this popup. It will not be retried.';
      } catch { state.textContent = 'Delivery is uncertain. The answer will not be retried.'; }
      if (!dismissed.has(key)) status(state.textContent);
    });
    buttons.append(button);
  }
  const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close';
  close.style.cssText = 'font:inherit;padding:10px 18px;min-height:44px;margin-top:16px';
  const dismiss = () => {
    dismissed.add(key); removeDialog();
    status('Popup closed. Closing sends no answer and grants no browser access.');
  };
  close.addEventListener('click', dismiss);
  dialog.append(title, note, state, buttons, close);
  // Escape dismisses presentation only. It never sends an approval or a denial.
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  document.body.append(dialog); dialog.showModal();
}

async function poll() {
  if (polling || document.hidden) return;
  polling = true;
  try {
    const response = await fetch('/api/browser-consent/pending', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) { removeDialog(); status('Sign in as the owner to view site-request approvals.'); return; }
    const data = await response.json();
    const cards = Array.isArray(data.cards) ? data.cards.filter(card => card.tool === 'browser_request_site_access' && card.target === 'reddit.com'
      && typeof card.requestId === 'string' && typeof card.binding === 'string' && Number(card.expiresAt) > Date.now()) : [];
    if (!cards.length) { removeDialog(); status('No pending site-request approval. Native browser access remains separate.'); return; }
    const card = cards[0];
    if (!attempted.has(`${card.requestId}:${card.binding}`) && !dismissed.has(`${card.requestId}:${card.binding}`)) status('A site request is waiting for your own click.');
    present(card);
  } catch { status('Could not refresh pending site-request approvals.'); }
  finally { polling = false; }
}
void poll();
setInterval(() => { void poll(); }, 2000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(); });
