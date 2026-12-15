// TermControl phone notifications (TF-096 part 7). A push carries no text; it
// wakes this worker, which asks the signed-in bridge what to show.
const pickupIdentity = value => ({ storeId: value.storeId, noticeId: value.noticeId, planDigest: value.planDigest,
  recipientId: value.recipientId, epoch: value.epoch, claimId: value.claimId });
async function pickupPost(route, body) {
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 8000);
  try {
    const response = await fetch(`/api/push/${route}`, { method: 'POST', credentials: 'include', cache: 'no-store',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: abort.signal });
    if (!response.ok) throw Error('Notification pickup is unavailable.');
    return await response.json();
  } finally { clearTimeout(timer); }
}
// Design ג (Noam, 15 Dec 2026): one summary notification that updates in place. What waits for
// Noam is a loud line in it, a bot that answered is a quiet line. A stop is always its own loud
// notification, and usage is its own quiet one. The words come ready from the bridge (phone-words.mjs).
const SUMMARY_TAG = 'termfleet-summary';
const MAX_LINES = 4;
const BADGE = '/app/badge-96.png';
async function summaryItems() {
  const [open] = await self.registration.getNotifications({ tag: SUMMARY_TAG });
  return Array.isArray(open?.data?.items) ? open.data.items : [];
}
function summaryView(items) {
  const waits = items.filter(item => item.kind === 'waits'), quiet = items.filter(item => item.kind !== 'waits');
  if (items.length === 1) return { title: items[0].title, body: items[0].body, url: items[0].url };
  const one = waits.length === 1 ? waits[0] : null;
  const title = one ? one.title : waits.length ? `${waits.length} דברים מחכים לך` : `${quiet.length} עדכונים מהבוטים`;
  const lines = [...(one ? [one.body].filter(Boolean) : waits.map(item => item.title)), ...quiet.map(item => item.title)];
  const shown = lines.slice(0, MAX_LINES);
  if (lines.length > MAX_LINES) shown.push(`ועוד ${lines.length - MAX_LINES}`);
  return { title, body: shown.join('\n'), url: one ? one.url : waits.length === 0 && quiet.length === 1 ? quiet[0].url : '/' };
}
async function showSummary(items, loud) {
  if (!items.length) { for (const note of await self.registration.getNotifications({ tag: SUMMARY_TAG })) note.close(); return; }
  const view = summaryView(items);
  await self.registration.showNotification(view.title, { body: view.body, tag: SUMMARY_TAG, renotify: loud, silent: !loud,
    dir: 'rtl', lang: 'he', badge: BADGE, data: { url: view.url, items } });
}
async function present(note, identity) {
  const kind = note.kind || 'info';
  if (kind === 'waits' || kind === 'finished') {
    // A newer notice from the same chat replaces its older line.
    const items = (await summaryItems()).filter(item => item.noticeId !== identity.noticeId && (note.url === '/' || item.url !== note.url));
    items.push({ ...identity, kind, title: note.title, body: note.body || '', url: note.url || '/' });
    return showSummary(items.slice(-12), kind === 'waits');
  }
  await self.registration.showNotification(note.title || 'TermFleet', { body: note.body, tag: identity.noticeId, renotify: kind === 'stopped',
    silent: kind === 'info', dir: 'rtl', lang: 'he', badge: BADGE, data: { url: note.url, ...identity } });
}
// Noam opened a chat (or the app's home): its lines leave the summary, quietly.
async function summarySeen(url) {
  const items = await summaryItems();
  if (!items.length) return;
  const left = items.filter(item => url === '/' ? item.kind === 'waits' : item.url !== url);
  if (left.length !== items.length) await showSummary(left, false);
}
const matches = (data, expected) => Object.entries(expected).every(([key, value]) => data?.[key] === value);
async function observePresentation(endpoint, item) {
  const expected = pickupIdentity(item);
  const own = await self.registration.getNotifications({ tag: item.noticeId });
  const inSummary = (await summaryItems()).some(line => matches(line, expected));
  if (!inSummary && !own.some(note => note.tag === item.noticeId && matches(note.data, expected))) return false;
  await pickupPost('receipt', { endpoint, ...expected, kind: 'observed-present' });
  return true;
}
async function pickUpNotifications(showPending) {
  let knownPickup = false;
  try {
    const subscription = await self.registration.pushManager.getSubscription();
    if (!subscription?.endpoint) throw Error('Notification registration is unavailable.');
    const endpoint = subscription.endpoint;
    let after = null;
    do {
      const page = await pickupPost('pending', { endpoint, after });
      if (page.version !== 1 || !Array.isArray(page.items)) throw Error('Unsupported notification pickup version.');
      knownPickup = true;
      for (const item of page.items) {
        if (item.state === 'uncertain') { await observePresentation(endpoint, item); continue; }
        if (!showPending || item.state !== 'pending') continue;
        const grant = await pickupPost('claim', { endpoint, ...item });
        if (grant.state === 'uncertain') {
          await observePresentation(endpoint, { ...item, claimId: grant.claimId });
          continue;
        }
        if (grant.state !== 'granted') continue;
        const identity = pickupIdentity(grant);
        if (Object.entries(pickupIdentity(item)).some(([key, value]) => key !== 'claimId' && identity[key] !== value)
          || !identity.claimId || !grant.note) throw Error('Notification presentation identity changed.');
        // A failure after this durable claim remains uncertain, including a lost
        // response after the browser accepted display. Never silently re-show it.
        await present(grant.note, identity);
        await pickupPost('receipt', { endpoint, ...identity, kind: 'display-request-resolved' });
      }
      after = page.next;
    } while (after);
  } catch { /* Keep exact pending/uncertain debt in the bridge. Never fetch global latest. */ }
  // A known queue answer is authoritative even when held, uncertain, or empty.
  // A content-free fallback is only for an unavailable/unsupported pickup path.
  // Pickup unavailable almost always means the computer at home does not answer.
  if (showPending && !knownPickup) await self.registration.showNotification('TermFleet לא זמין כרגע', {
    body: 'המחשב בבית לא עונה. כדאי לבדוק שהוא דלוק.', tag: 'termcontrol', data: { url: '/' },
    dir: 'rtl', lang: 'he', badge: BADGE,
  });
}
let pickupTurn = Promise.resolve();
const queuePickup = showPending => (pickupTurn = pickupTurn.catch(() => {}).then(() => pickUpNotifications(showPending)));
self.addEventListener('push', event => event.waitUntil(queuePickup(true)));
self.addEventListener('message', event => {
  if (event.data?.type === 'push-pickup-version') event.ports[0]?.postMessage({ version: 1 });
  if (event.data?.type === 'push-pickup-reconcile') event.waitUntil(queuePickup(false));
  if (event.data?.type === 'summary-seen') event.waitUntil(pickupTurn.catch(() => {}).then(() => summarySeen(String(event.data.url || '/'))));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  // Tapping the summary opens the app, so everything in it has been seen.
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const tab of tabs) {
      if ('focus' in tab) { await tab.focus(); if ('navigate' in tab) await tab.navigate(url); return; }
    }
    await self.clients.openWindow(url);
  })());
});

// Share to TermControl (TF-096, Noam 2026-10-19: "maybe add TermFleet as a Share option?").
// Android's Share sheet posts the picture to /share. The worker keeps it in a local
// cache (never sent anywhere) and opens the app, which asks which chat gets it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share' || url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    let kept = 0;
    try {
      const form = await event.request.formData();
      const cache = await caches.open('share-inbox');
      for (const file of form.getAll('image')) {
        if (!file || typeof file === 'string' || !String(file.type).startsWith('image/')) continue;
        await cache.put(new Request(`/shared/${Date.now()}-${kept++}`), new Response(file, { headers: { 'content-type': file.type, 'x-file-name': encodeURIComponent(file.name || 'shared picture') } }));
      }
      // Links and text (Noam 2026-10-20: share from another app, then pick the bot).
      const words = ['title', 'text', 'url'].map((k) => String(form.get(k) || '').trim().slice(0, 20000));
      if (words.some(Boolean)) {
        const [title, text, link] = words;
        await cache.put(new Request('/shared/words'), new Response(JSON.stringify({ title, text, url: link }), { headers: { 'content-type': 'application/json' } }));
        kept++;
      }
    } catch { kept = 0; }
    return Response.redirect(`/?share=${kept}`, 303);
  })());
});
