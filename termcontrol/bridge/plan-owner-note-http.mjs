const route = '/api/termfleet-plan/owner-note';
const taskIds = new Set(['S2.134', 'S2.138', 'S2.148']);
const required = ['project', 'taskId', 'note', 'revision', 'generation', 'operationId'];
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const response = (res, status, code) => {
  res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'});
  res.end(JSON.stringify({ok:status===200,code})); return true;
};
function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== required.length
    || !required.every(k=>Object.hasOwn(body,k))) return null;
  if (body.project !== 'termfleet' || !taskIds.has(body.taskId)) return null;
  if (!Number.isSafeInteger(body.revision) || body.revision < 1
    || !Number.isSafeInteger(body.generation) || body.generation < 1
    || typeof body.operationId !== 'string' || !uuidV4.test(body.operationId)) return null;
  if (typeof body.note !== 'string' || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(body.note)) return null;
  const note = body.note.trim();
  if (!note || note.length > 420 || Buffer.byteLength(note)>1200) return null;
  return {taskId:body.taskId,note:'הערת בעלים: '+note,revision:body.revision,generation:body.generation,operationId:body.operationId.toLowerCase()};
}
async function read(req) {
  const parts=[]; let bytes=0;
  // Keep the HTTP stream alive long enough to return a bounded 413.
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    bytes+=chunk.length;
    if(bytes>2048) { req.resume(); return {error:413}; }
    parts.push(chunk);
  }
  return {body:JSON.parse(utf8.decode(Buffer.concat(parts)))};
}
export function createPlanOwnerNoteHttp({ enabled=false, authenticate, ownerId, origin, saveNote, maintenanceOpen }) {
  if (enabled !== true) return async () => false;
  const url=new URL(origin);
  if (url.protocol!=='https:' || url.origin!==origin || typeof ownerId!=='string' || !ownerId
    || ![authenticate,saveNote,maintenanceOpen].every(fn=>typeof fn==='function')) throw new TypeError('Known HTTPS origin, owner, and canonical writer required');
  const isOwner=req=>{try{return authenticate(req)?.id===ownerId;}catch{return false;}};
  return async (req,res,url)=>{
    if (url.pathname!==route) return false;
    if (!isOwner(req)) return response(res,403,'owner-required');
    if (req.method!=='POST') return response(res,405,'post-required');
    if (url.search || req.headers.origin!==origin || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin')) return response(res,403,'same-origin-required');
    if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type']||'')) return response(res,415,'json-required');
    let input;
    try {input=await read(req);}catch{return response(res,400,'invalid-json');}
    if(input.error)return response(res,input.error,'too-large');
    const note=validate(input.body);
    if (!note) return response(res,400,'note-scope-invalid');
    if (!isOwner(req) || !maintenanceOpen(req)) return response(res,403,'owner-or-maintenance-changed');
    try {
      const receipt=await saveNote(note);
      if(receipt==='saved')return response(res,200,'saved');
      if(receipt==='conflict')return response(res,409,'refresh-required');
      return response(res,503,'not-confirmed');
    }catch{return response(res,503,'not-confirmed');}
  };
}
