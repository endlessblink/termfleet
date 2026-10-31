// Process-local admission fence, not authorization or universal quiescence.
// A request's actual handler must settle even when its HTTP client disconnects.
export const maintenanceRefusal = () => ({
  ok: false, code: 'server_stopping', accepted: false,
  outcome: 'not_accepted_this_attempt', previousOutcome: 'unknown',
  error: 'Maintenance is in progress. This request attempt was not accepted. A previous attempt may already have been saved; check the conversation before resending.',
});

export function maintenanceReadOnly(req) {
  if (req.method !== 'GET') return false;
  let url;
  try { url = new URL(req.url, 'http://maintenance.invalid'); } catch { return false; }
  return ['/', '/index.html', '/login', '/sw.js', '/api/action-evidence', '/api/app-version', '/api/bot-artifact'].includes(url.pathname)
    || url.pathname.startsWith('/app/');
}

export function createMaintenanceAdmission() {
  let sealed = false, epoch = 0;
  const requests = new WeakMap(), pending = new Set();
  return {
    admit(req) {
      const readOnly = maintenanceReadOnly(req);
      if (sealed && !readOnly) return false;
      const record = { epoch, readOnly, refused: false };
      requests.set(req, record);
      if (!readOnly) pending.add(record);
      return true;
    },
    // Only call at a known pre-effect boundary. Already admitted nested async
    // operations finish with their original receipts and remain pending instead.
    assertCurrent(req) {
      let record = requests.get(req);
      if (!record) {
        record = { epoch: -1, readOnly: false, refused: true };
        requests.set(req, record);
        throw Object.assign(new Error('Request admission was not recorded.'), { code: 503, maintenanceAdmission: true });
      }
      if (!record.readOnly && sealed && record.epoch !== epoch) {
        record.refused = true;
        throw Object.assign(new Error(maintenanceRefusal().error), { code: 503, maintenanceAdmission: true });
      }
    },
    refused(req) { return requests.get(req)?.refused === true; },
    finish(req) { const record = requests.get(req); if (record) pending.delete(record); },
    seal() { if (!sealed) { sealed = true; epoch++; } return epoch; },
    snapshot() { return { protocol: 'maintenance-admission-v1', sealed, epoch,
      pending_handlers: pending.size, handlers_settled: sealed && pending.size === 0,
      quiescence_verified: false }; },
  };
}
