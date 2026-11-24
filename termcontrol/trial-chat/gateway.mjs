import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile, unlink } from 'node:fs/promises';
import { join, resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentUser } from '../bridge/auth.mjs';
import { crossSiteWrite } from '../bridge/guard.mjs';
import { call } from '../core/client.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function body(req) {
  let data = ''; for await (const part of req) {
    data += part; if (Buffer.byteLength(data) > 12 * 1024 * 1024) throw Error('Message exceeds 12 MB');
  }
  return JSON.parse(data);
}
function publicEntry(entry) {
  const { location, file, data, token, ...payload } = entry.payload;
  return { ...entry, payload };
}
function publicView(view) {
  const projection = view.projection;
  return { ...view, entries: view.entries.map(publicEntry), ...(projection ? { projection: { ...projection,
    openItems: projection.openItems.map(publicEntry), activity: { ...projection.activity,
      active: projection.activity.active.map(publicEntry), running: projection.activity.running.map(publicEntry),
      waiting: projection.activity.waiting.map(publicEntry), latestReport: projection.activity.latestReport ? publicEntry(projection.activity.latestReport) : null },
  } } : {}) };
}
function pictureBytes(picture) {
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(picture.data || '');
  if (!match) throw Error('Choose a supported picture');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > 8 * 1024 * 1024) throw Error('Picture exceeds 8 MB');
  const mime = imageType(bytes);
  if (mime !== match[1]) throw Error('Picture bytes do not match its type');
  return { bytes, mime, digest: createHash('sha256').update(bytes).digest('hex') };
}
function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (/^GIF8[79]a/.test(bytes.subarray(0, 6).toString())) return 'image/gif';
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/.test(bytes.subarray(0, 1024).toString())) return 'image/svg+xml';
  return null;
}

/** Mount inside the existing signed-in gateway, never as a new core HTTP server.
 * No import-time effects. Ingress defaults OFF until exclusive trial ownership is checked.
 */
export function createTrialChatHandler({ runner, allowMessages = async () => false,
  assetsDirectory = fileURLToPath(new URL('./dist', import.meta.url)), title = 'health-coach' }) {
  let sending = Promise.resolve();
  return async function trialChat(req, res, url) {
    if (!(url.pathname === '/app/trial' || url.pathname.startsWith('/app/trial/') || url.pathname === '/api/trial-chat' || url.pathname.startsWith('/api/trial-chat/'))) return false;
    try {
      if (!currentUser(req, { readOnly: true })) { send(res, 401, { error: 'Sign in required' }); return true; }
      if (crossSiteWrite(req)) { send(res, 403, { error: 'Same-site request required' }); return true; }
      if (url.searchParams.has('conversation') && url.searchParams.get('conversation') !== runner.owner.conversation) { send(res, 403, { error: 'Conversation scope mismatch' }); return true; }
      if (req.method === 'GET' && url.pathname.startsWith('/app/trial')) {
        const relative = url.pathname.replace(/^\/app\/trial\/?/, '') || 'index.html';
        const path = resolve(assetsDirectory, relative);
        if (!path.startsWith(resolve(assetsDirectory) + sep)) { send(res, 404, {}); return true; }
        const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
        const bytes = await readFile(path);
        res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(bytes); return true;
      }
      const route = url.pathname.slice('/api/trial-chat'.length);
      if (req.method === 'GET' && route === '/view') {
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 60)));
        const before = url.searchParams.get('before');
        if (!Number.isSafeInteger(limit) || (before && (!Number.isSafeInteger(Number(before)) || Number(before) < 1))) throw Error('Invalid page');
        const result = await call(runner.directory, runner.owner.token, 'GET', `/view?limit=${limit}${before ? `&before=${before}` : ''}`);
        if (result.status !== 200) { send(res, 503, { error: 'Record unavailable' }); return true; }
        send(res, 200, { title, ownerSender: runner.owner.sender, source: 'record-core/1', view: publicView(result.body) }); return true;
      }
      if (req.method === 'GET' && route.startsWith('/attachments/')) {
        const id = route.slice('/attachments/'.length); if (!UUID.test(id)) throw Error('Invalid attachment');
        const view = await runner.view(); const entry = view.entries.find(e => e.id === id && e.kind === 'attachment');
        if (!entry) { send(res, 404, {}); return true; }
        const path = resolve(entry.payload.location || '');
        if (!path.startsWith(resolve(runner.directory, 'attachments') + sep)) throw Error('Invalid attachment location');
        const bytes = await readFile(path);
        if (createHash('sha256').update(bytes).digest('hex') !== entry.payload.digest) throw Error('Attachment checksum mismatch');
        res.writeHead(200, { 'content-type': imageType(bytes) || 'application/octet-stream', 'content-disposition': imageType(bytes) ? 'inline' : 'attachment', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'" }); res.end(bytes); return true;
      }
      if (req.method === 'POST' && route === '/stop') {
        await runner.stop(); send(res, 200, { stopped: true }); return true;
      }
      if (req.method === 'POST' && route === '/message') {
        if (!(await allowMessages())) { send(res, 409, { error: 'Trial ingress remains disabled until exclusive ownership is verified' }); return true; }
        const input = await body(req);
        if (!UUID.test(input.id) || typeof input.text !== 'string' || input.text.length > 24000 || !Array.isArray(input.pictures) || input.pictures.length > 4 || (!input.text.trim() && !input.pictures.length)) throw Error('Invalid message');
        // Validate all bytes before recording a message or starting its turn.
        const pictures = input.pictures.map(picture => ({ ...pictureBytes(picture), name: String(picture.name || 'Picture').slice(0, 200) }));
        const operation = sending.catch(() => {}).then(async () => {
          if (!(await allowMessages())) throw Error('Trial ownership no longer verified');
          const view = await runner.view(); if (view.stopped) await runner.resume(); // his new message continues the chat (D38)
          const existing = view.entries.find(e => e.id === input.id);
          if (existing) {
            if (existing.kind !== 'owner-message' || existing.payload.text !== input.text) throw Error('Message identity conflict');
            const previous = view.entries.filter(e => e.kind === 'attachment' && e.relates_to === existing.id);
            if (previous.length !== pictures.length || previous.some((entry, i) => entry.payload.digest !== pictures[i].digest)) throw Error('Partial send: inspect the record before trying again');
            return { id: existing.id, accepted: true };
          }
          const message = await runner.write(runner.owner, 'message', { text: input.text, assignedRun: runner.bot.run }, null, { id: input.id, recipient: runner.bot.sender });
          await mkdir(join(runner.directory, 'uploads'), { recursive: true, mode: 0o700 });
          for (const picture of pictures) {
            const id = (await import('node:crypto')).randomUUID(); const path = join(runner.directory, 'uploads', id);
            await writeFile(path, picture.bytes, { mode: 0o600, flag: 'wx' });
            try { await runner.write(runner.owner, 'attachment', { id, digest: picture.digest, file: path, mime: picture.mime, name: picture.name }, message.id, { id }); }
            finally { await unlink(path).catch(() => {}); }
          }
          // No real provider is chosen here. The parent supplies an authorized runner.
          void runner.drain().catch(() => {});
          return { id: message.id, accepted: true };
        });
        sending = operation; send(res, 200, await operation); return true;
      }
      send(res, 404, { error: 'Unknown trial route' }); return true;
    } catch (error) {
      // Never expose local paths/capabilities or raw provider errors to a browser.
      send(res, 503, { error: 'Trial request was not confirmed. Check the record; do not automatically resend.' }); return true;
    }
  };
}
