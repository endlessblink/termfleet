// Mobile display only: use canonical outstanding questions and existing chat identities.
const paneId = /^[A-Za-z0-9_-]{1,160}$/;
export const exactInboxQuestion = (listed, current) =>
  typeof listed === 'string' && listed.length > 0 && listed === current;
const tick = value => {
  if (!value) return 0;
  const result=typeof value==='string'&&!/^\d+$/.test(value)?Date.parse(value):Number(value);
  return Number.isFinite(result)?result:0;
};
const timestamp = (r, kind) => kind==='bot'
  ? Math.max(tick(r.lastAt),tick(r.lastUsedAt))
  : Math.max(tick(r.lastUsedAt),tick(r.lastActiveAt),tick(r.updatedAt));
export function mobileInbox(waiting, rows, kind, {visitsOnly=false}={}) {
  const recentTime = r => visitsOnly ? tick(r.lastUsedAt) : timestamp(r,kind);
  const byId = new Map(rows.filter(row=>row?.id && !row.hidden).map(row=>[row.id,row]));
  const seen = new Set(), pendingIds=new Set(), pending=[];
  for(const entry of waiting){
    if(entry?.source!==kind||entry.kind!=='answer'||typeof entry.go!=='string')continue;
    const prefix=kind==='bot'?'#bot:':'#';
    if(!entry.go.startsWith(prefix))continue;
    const id=entry.go.slice(prefix.length);
    if(!paneId.test(id)||!byId.has(id))continue;
    const exact=typeof entry.questionId==='string' && entry.questionId.length>0 && entry.questionId.length<=512?entry.questionId:null;
    const key=id+':'+(exact||'conversation');
    if(seen.has(key))continue;
    seen.add(key);pendingIds.add(id);
    pending.push({entry,id,exact,row:byId.get(id)});
  }
  return {pending,pendingIds,recent:[...byId.values()].filter(r=>!pendingIds.has(r.id))
    .sort((a,b)=>recentTime(b)-recentTime(a))};
}

export function renderMobileWaiting(items,{ui,esc,botAvatar,blobSvg,icon,terminalRowPreview}){
  if(!items.length)return '';
  const title=ui('Waiting for your reply','מחכה לתשובה שלך');
  const row=({entry:i,id,exact,row})=>`<button type="button" class="waiting-row mobile-inbox-question" data-go="${esc(i.go)}" ${exact?`data-question-id="${esc(exact)}"`:''} data-key="waiting:${esc(i.key)}">${i.source==='bot'?botAvatar(row,34):blobSvg(row,34)}<span class="waiting-copy"><bdi class="waiting-who" dir="auto">${esc(i.who)}</bdi><bdi class="waiting-what" dir="auto">${esc(terminalRowPreview(i.what))}</bdi></span><span class="mobile-inbox-arrow" aria-hidden="true">${icon('back')}</span></button>`;
  const [first, rest]=[items.slice(0,3),items.slice(3)];
  return `<section class="mobile-inbox-waiting" data-key="mobile-waiting" aria-label="${title}"><h2>${ui('Waiting for you','מחכה לך')}</h2><div class="mobile-waiting-list">${first.map(row).join('')}${rest.length?`<details class="mobile-inbox-extra" data-key="mobile-inbox-extra"><summary>${ui(`More waiting requests (${rest.length})`,`עוד בקשות שמחכות (${rest.length})`)}</summary>${rest.map(row).join('')}</details>`:''}</div></section>`;
}
export function renderDesktopWaiting(items,{ui,esc,open}){
  if(!items.length)return '';
  const tag={try:ui('Try','לנסות'),approve:ui('Approve','לאשר'),answer:ui('Answer','לענות')};
  const answerable=items.filter(i=>i.kind!=='try' && i.source==='terminal').length;
  return `<details class="waiting-panel" data-key="waiting"${open?' open':''}><summary><span class="waiting-title">${ui('Waiting for you','ממתין לך')}</span><span class="waiting-count">${items.length}</span>${answerable>1?`<button type="button" class="open-inbox">${ui('Answer all here','מענה לכולם כאן')}</button>`:''}</summary><div class="waiting-list">${items.map(i=>`<button type="button" class="waiting-row waiting-${esc(i.kind)}" data-go="${esc(i.go)}"${i.questionId?` data-question-id="${esc(i.questionId)}"`:''} data-key="waiting:${esc(i.key)}"><span class="waiting-tag">${esc(tag[i.kind] || i.kind)}</span><span class="waiting-copy"><span class="waiting-who" dir="auto">${esc(i.who)}</span><span class="waiting-what" dir="auto">${esc(i.what)}</span><span class="waiting-todo" dir="auto">${esc(i.kind==='try'?ui('Try: ','לנסות: ')+i.todo:i.todo)}</span></span></button>`).join('')}</div></details>`;
}
