// Thin, store-free client for the disabled v1 admission foundation. Receipts from
// reserve/settle are historical; only snapshot reads the current session state.
// No delivery, retry, fallback or close is performed here.
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const id = (value, limit) => typeof value === 'string' && value.length > 0 && value.length <= limit && /^[A-Za-z0-9._:-]+$/.test(value);
const counter = value => Number.isSafeInteger(value) && value >= 0;
const revision = value => typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value) && BigInt(value) <= 18446744073709551615n;
const errorCodes = new Set(['version', 'invalid', 'authority', 'run', 'revision', 'reservation', 'pending', 'capacity', 'overflow', 'closed', 'disabled', 'unavailable']);
function fail(code) { throw Object.assign(new Error(code), { code }); }

function validReceipt(receipt) {
  return receipt && receipt.version === 1 && id(receipt.id, 256)
    && uuid(receipt.authorityId) && uuid(receipt.runtimeRunId)
    && revision(receipt.revision) && counter(receipt.pending) && counter(receipt.inflight)
    && receipt.automaticCloseEnabled === false;
}

export function createSessionAdmissionClient(request) {
  if (typeof request !== 'function') fail('admission_invalid');
  const binding = receipt => {
    if (!validReceipt(receipt)) fail('admission_invalid');
    return { version: 1, id: receipt.id, authorityId: receipt.authorityId, runtimeRunId: receipt.runtimeRunId };
  };
  const exchange = async (payload, expected, states) => {
    let response;
    try { response = await request(payload); } catch { fail('admission_unavailable'); }
    if (response?.type === 'error') {
      const code = typeof response.message === 'string' && response.message.startsWith('admission_') ? response.message.slice(10) : '';
      fail(errorCodes.has(code) ? response.message : 'admission_unavailable');
    }
    const receipt = response?.receipt;
    if (response?.type !== 'sessionAdmission') fail('admission_unavailable');
    if (!validReceipt(receipt) || !states.includes(receipt.state)
      || Object.entries(expected).some(([key, value]) => receipt[key] !== value)
      || (receipt.state !== 'snapshot' && (!id(receipt.workId, 128) || !uuid(receipt.reservationId)))
      || (receipt.state === 'snapshot' && (receipt.workId !== undefined || receipt.reservationId !== undefined))) fail('admission_invalid_receipt');
    return Object.freeze({ ...receipt });
  };
  return Object.freeze({
    snapshot: async paneId => {
      if (!id(paneId, 256)) fail('admission_invalid');
      return exchange({ type: 'sessionAdmissionSnapshot', version: 1, id: paneId }, { id: paneId }, ['snapshot']);
    },
    reserve: async (snapshot, workId) => {
      const bound = binding(snapshot);
      if (snapshot.state !== 'snapshot' || !id(workId, 128)) fail('admission_invalid');
      return exchange({ type: 'reserveSessionWork', ...bound, workId }, { ...bound, workId }, ['reserved', 'settled']);
    },
    settle: async receipt => {
      const bound = binding(receipt);
      if (!['reserved', 'settled'].includes(receipt.state) || !id(receipt.workId, 128) || !uuid(receipt.reservationId)) fail('admission_invalid');
      const fields = { ...bound, workId: receipt.workId, reservationId: receipt.reservationId };
      return exchange({ type: 'settleSessionWork', ...fields }, fields, ['settled']);
    },
  });
}
