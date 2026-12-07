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
  // S2.161 design C / C01: a bot that waits for him stays listed by name (with its count) as well; only terminals move up.
  return {pending,pendingIds,recent:[...byId.values()].filter(r=>kind==='bot' || !pendingIds.has(r.id))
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

export function renderArchive(list,lf,{compact=false,open=false,quiet=false,ui,esc,card,archiveSvg}){
  if(!Number(lf.archiveDays) && !list.length && !lf.archiveCats.length)return '';
  const days=Number(lf.archiveDays) || 7,newest=(a,b)=>Number(b.lastActiveAt || 0)-Number(a.lastActiveAt || 0);
  const known=id=>lf.archiveCats.some(c=>c.id===id);
  const groups=[...lf.archiveCats.map(c=>({id:c.id,name:c.name,rows:list.filter(p=>lf.archiveCat?.[p.id]===c.id)})),{id:'',name:ui('Not sorted yet','עוד לא ממוין'),rows:list.filter(p=>!known(lf.archiveCat?.[p.id]))}];
  return `<details class="projgroup archive-group${compact?' archive-compact':''}${quiet?' archive-desktop-quiet':''}" data-key="archive" data-archive${open?' open':''}><summary class="projhead">${archiveSvg}<span>${ui('Archive','ארכיון')}</span>${(!compact && !quiet) || list.length?`<span class="count">${list.length}</span>`:''}<button type="button" class="list-more" data-archive-menu aria-label="${ui('Archive options','אפשרויות ארכיון')}">⋯</button></summary><div class="archive-body" data-key="archive-body">${compact||quiet&&!list.length?(list.length?'':`<p class="archive-note">${ui('Archive is empty','הארכיון ריק')}</p>`):`<p class="archive-note" data-key="archive-note">${list.length?ui(`Quiet for ${days} days or more. Nothing here is closed; a new message brings a chat back.`,`שקטות ${days} ימים ויותר. שום דבר כאן לא נסגר; הודעה חדשה מחזירה שיחה.`):ui(`Nothing here yet. A chat with no activity for ${days} days moves here by itself; waiting for you, it never does.`,`עוד ריק. שיחה בלי פעילות ${days} ימים עוברת לכאן מעצמה; שיחה שממתינה לכם — אף פעם לא.`)}</p>`}${groups.filter(g=>g.rows.length || g.id).map(g=>`<div class="archive-cat" data-key="acat:${esc(g.id || 'none')}" data-archive-cat="${esc(g.id)}"><div class="archive-cat-head"><span dir="auto">${esc(g.name)}</span><span>${g.rows.length}</span></div><div class="group-rows">${[...g.rows].sort(newest).map(card).join('') || `<div class="folder-empty">${ui('Sort chats here from their ⋯ menu.','ממיינים לכאן שיחות מתפריט ⋯ שלהן.')}</div>`}</div></div>`).join('')}</div></details>`;
}

/** Preserve only the exact project groups the legacy per-group buttons could safely offer. */
export function legacyLaunchProjects(panes,{groupId,name,allowPicker=false}={}){
  const ids=groupId?[groupId]:allowPicker?[...new Set(panes.map(p=>p.mapGroupId).filter(Boolean))]:[];
  return ids.flatMap(id=>{
    const owned=panes.filter(p=>p.mapGroupId===id && p.cwd && p.alive!==false);
    if(!owned.length || new Set(owned.map(p=>p.cwd)).size!==1 || new Set(owned.map(p=>p.project)).size!==1)return [];
    const {project,cwd}=owned[0];
    if(!project || panes.some(p=>p.project===project && p.mapGroupId!==id))return [];
    return [{id,name:groupId&&name||project,cwd,project}];
  });
}
