/**
 * The "Rooms" list section (several agents in one chat). Moved out of index.html whole
 * (stop-the-bloat rule, Noam 28 Nov 2026); unchanged apart from taking ui/esc as arguments.
 */
export function roomsPanelHtml(data,{ui,esc}){
  if(!data)return '';
  const rooms=data.rooms || [];
  const open=sessionStorage.getItem('termcontrol-rooms-open')!=='closed';
  const list=rooms.map(room=>`<button type="button" class="room-row" data-room="${esc(room.id)}" data-key="room:${esc(room.id)}"><span class="room-icon" aria-hidden="true">#</span><span class="room-copy"><span class="room-name" dir="auto">${esc(room.name)}</span><span class="room-last" dir="auto">${room.last?`${esc(room.last.author==='You'?ui('You','אני'):room.last.author)}: ${esc(room.last.text)}`:esc(room.members.map(m=>'@'+m.handle).join(' '))}</span></span>${room.waiting?`<span class="room-busy" aria-label="${ui('Agents are answering','סוכנים עונים')}"><i></i><i></i><i></i></span>`:''}</button>`).join('');
  if(!rooms.length)return '';
  return `<details class="rooms-panel" data-key="rooms"${open?' open':''}><summary><span>${ui('Rooms','חדרים')}</span>${rooms.length?`<span class="attention-count">${rooms.length}</span>`:''}</summary><div class="rooms-list">${list || `<p class="rooms-empty">${ui('Put several agents in one chat. Mention one with @ to ask it directly.','שימו כמה סוכנים בשיחה אחת. כתבו @ ושם כדי לפנות לאחד מהם.')}</p>`}</div></details>`;
}
