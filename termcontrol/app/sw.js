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
async function observePresentation(endpoint, item) {
  const expected = pickupIdentity(item);
  const present = await self.registration.getNotifications({ tag: item.noticeId });
  if (!present.some(note => note.tag === item.noticeId && Object.entries(expected).every(([key, value]) => note.data?.[key] === value))) return false;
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
        await self.registration.showNotification(grant.note.title || 'TermControl', {
          body: grant.note.body, tag: identity.noticeId, data: { url: grant.note.url, ...identity },
          icon: '/app/icon-192.png', badge: '/app/icon-192.png',
        });
        await pickupPost('receipt', { endpoint, ...identity, kind: 'display-request-resolved' });
      }
      after = page.next;
    } while (after);
  } catch { /* Keep exact pending/uncertain debt in the bridge. Never fetch global latest. */ }
  // A known queue answer is authoritative even when held, uncertain, or empty.
  // A content-free fallback is only for an unavailable/unsupported pickup path.
  if (showPending && !knownPickup) await self.registration.showNotification('TermControl', {
    body: 'A bot has something for you.', tag: 'termcontrol', data: { url: '/' },
    icon: '/app/icon-192.png', badge: '/app/icon-192.png',
  });
}
let pickupTurn = Promise.resolve();
const queuePickup = showPending => (pickupTurn = pickupTurn.catch(() => {}).then(() => pickUpNotifications(showPending)));
self.addEventListener('push', event => event.waitUntil(queuePickup(true)));
self.addEventListener('message', event => {
  if (event.data?.type === 'push-pickup-version') event.ports[0]?.postMessage({ version: 1 });
  if (event.data?.type === 'push-pickup-reconcile') event.waitUntil(queuePickup(false));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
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
