import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
const ids = new Set(['S2.134','S2.138','S2.148']);
const notePrefix='הערת בעלים: ';
const snapshotPath = '/api/termfleet-plan/owner-note';
const formPath = '/termfleet-plan/owner-note';
const clientPath = '/termfleet-plan/owner-note.js';
const bounds = SecurityHeaders();
function SecurityHeaders(){
  return Object.freeze({'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer',
  'content-security-policy':"default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"});
}
export function createReadOwnerNote({database}){
  if(typeof database!=='string'||!path.isAbsolute(database))throw new TypeError('Bind the exact canonical database at startup');
  return function read(taskId){
    if(!ids.has(taskId))return null;
    const db=new DatabaseSync(database,{readOnly:true});
    try {
      db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=500; BEGIN');
      const row=db.prepare('SELECT generation, row_revision AS revision FROM plan_meta CROSS JOIN plan_authority WHERE singleton=1 AND task_id=? AND active=1').get(taskId);
      if(!row)return null;
      const recent=db.prepare("SELECT result_json FROM plan_operations WHERE task_id=? AND json_valid(result_json) AND substr(json_extract(result_json,'$.note'),1,?)=? ORDER BY generation DESC LIMIT 10").all(taskId,notePrefix.length,notePrefix);
      const notes=recent.map(({result_json})=>JSON.parse(result_json)).filter(n=>n.id===taskId&&typeof n.note==='string'&&n.note.startsWith(notePrefix)).map(n=>n.note.slice(notePrefix.length)).filter(n=>n.length<=420);
      return {project:'termfleet',taskId,generation:row.generation,revision:row.revision,notes};
    } finally {
      db.close();
    }
  };
}
function send(res, status, text, type='application/json; charset=utf-8'){
  res.writeHead(status,{'content-type':type,...bounds});res.end(type.startsWith('application/json')?JSON.stringify(text):text);return true;
}
const page='<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>הערה למשימה</title><main><h1>הערה למשימה</h1><p role="status">טוען את הכרטיס…</p><ul aria-label="הערות אחרונות"></ul><form hidden><label for="note">הערה חדשה</label><textarea id="note" required maxlength="420" rows="4"></textarea><button type="submit">שמירת הערה</button></form></main><script src="'+clientPath+'"></script></html>';
export function createOwnerNoteView({enabled=false,authenticate,ownerId,read,client}){
  if(enabled!==true)return async()=>false;
  if(typeof ownerId!=='string'||!ownerId||typeof authenticate!=='function'||typeof read!=='function'||typeof client!=='string')throw new TypeError('Owner and canonical reader required');
  return async function route(req,res,url){
    if(![snapshotPath,formPath,clientPath].includes(url.pathname)||req.method!=='GET')return false;
    let authorized=false;try{authorized=authenticate(req)?.id===ownerId;}catch{}
    if(!authorized)return send(res,403,{ok:false,code:'owner-required'});
    if(url.pathname===clientPath)return url.search?send(res,400,{ok:false}):send(res,200,client,'text/javascript; charset=utf-8');
    const params=[...url.searchParams];const taskId=url.searchParams.get('task');
    if(params.length!==1||params[0][0]!=='task'||!ids.has(taskId))return send(res,400,{ok:false,code:'note-scope-invalid'});
    if(url.pathname===formPath)return send(res,200,page,'text/html; charset=utf-8');
    try {const state=read(taskId);return state?send(res,200,state):send(res,404,{ok:false,code:'unknown-card'});}
    catch{return send(res,503,{ok:false,code:'canonical-read-unavailable'});}
  };
}
