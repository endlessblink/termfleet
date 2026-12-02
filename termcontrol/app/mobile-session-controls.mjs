// Presentation only: mutation capabilities stay in the existing session handlers.
const phone='(max-width:600px)';
// Sidebar text is a display preview only; raw feed and message search are unchanged.
export const terminalRowPreview=value=>String(value??'')
 .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g,'$1')
 .replace(/([`*_~])\1+([^\n]+?)\1+/g,'$2')
 .replace(/`([^`\n]+)`/g,'$1').replace(/\s+/g,' ').trim();
export const loadedChatMatches=(rows,query)=>{const q=query.trim().toLocaleLowerCase();return q?[...rows].filter(row=>row.textContent.toLocaleLowerCase().includes(q)):[]};
export const commandDraft=(pane,command)=>{
 const text=command.trim();
 if(!text||/[\r\n\x00-\x1f\x7f]/.test(text)||pane.inputReach?.ok!==true||pane.alive===false)return null;
 if(pane.provider==='shell')return !pane.producing&&pane.turn!=='working'&&pane.turn!=='waiting'?text:null;
 if(!['claude','codex'].includes(pane.provider)||pane.producing||['working','waiting'].includes(pane.turn))return null;
 const body=text.replace(/^!\s*/,'');return body?'!'+body:null;
};
export function mountMobileSessionControls({header,main,ui,current,closeSession,stageCommand,stopSession,detailNodes=[]}) {
 header.querySelector('.mobile-session-controls')?.remove();
 document.querySelector('#mobile-session-sheet')?.remove();
 const button=document.createElement('button');button.type='button';button.className='mobile-session-controls';const label=ui('Session controls','שליטה בסשן');button.setAttribute('aria-label',label);button.title=label;button.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h5m4 0h7M4 12h10m4 0h2M4 18h3m4 0h9"/><circle cx="11" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="9" cy="18" r="2"/></svg>';button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-expanded','false');header.append(button);
 let restoreDetails=()=>{},dispose=()=>{};
 const takeDetails=holder=>{
  const places=detailNodes.filter(node=>node?.parentNode).map(node=>{const marker=document.createComment('session-detail');node.before(marker);holder.append(node);return [node,marker]});
  restoreDetails=()=>{for(const [node,marker] of places)marker.replaceWith(node);restoreDetails=()=>{}};
 };
 const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 button.onclick=()=>{
  const viewport=matchMedia(phone), opening=current();if(!opening||button.getAttribute('aria-expanded')==='true')return;
  const pin=opening.id;
  const now=()=>{const value=current();return value?.id===pin?value:null};
  const dialog=el('dialog');dialog.id='mobile-session-sheet';dialog.dir=document.documentElement.dir==='rtl'?'rtl':'ltr';dialog.setAttribute('aria-labelledby','mobile-session-title');
  document.body.append(dialog);const initial=ui('Session controls','שליטה בסשן');
  const openControl=()=>button;
  let returnFocus=openControl,scroll=false;
  const onViewport=()=>dismiss();
  dispose=()=>{
    restoreDetails();viewport.removeEventListener('change',onViewport);
    dialog.remove();button.removeAttribute('aria-controls');button.setAttribute('aria-expanded','false');dispose=()=>{};
  };
  const dismiss=(focus=openControl,follow=false)=>{returnFocus=focus;scroll=follow;restoreDetails();dialog.close()};
  dialog.onclose=()=>{
    const target=returnFocus();dispose();
    if(target?.isConnected){target.focus({preventScroll:true});if(scroll)target.scrollIntoView({block:'center'})}
  };
  viewport.addEventListener('change',onViewport);
  const action=(label,fn,detail='',danger=false)=>{const b=el('button');b.type='button';b.append(el('span',label));if(detail)b.append(el('small',detail));if(danger)b.className='mobile-session-danger';b.onclick=fn;return b};
  const panel=(title,...content)=>{
   restoreDetails();
   const h=el('div');h.className='mobile-session-titlebar';
   const heading=el('h2',title);heading.id='mobile-session-title';heading.tabIndex=-1;
   const x=action('×',()=>dismiss());x.setAttribute('aria-label',ui('Dismiss menu','סגירת התפריט'));h.append(heading,x);
   dialog.replaceChildren(h,...content);
   if(dialog.open)heading.focus({preventScroll:true});
  };
  const caption=text=>{const p=el('p',text);p.className='mobile-session-note';return p};
  const prev=()=>action(ui('Back to session controls','חזרה לשליטה בסשן'),menu);
  const pinnedAction=fn=>()=>{const pane=now();if(!pane)return dismiss();fn(pane)};
  const form=(title,label,commit,note,submit)=>{
   const wrap=el('form'),l=el('label',label),field=el('input');field.required=true;field.maxLength=240;field.dir='auto';l.append(field);
   const go=el('button',commit);go.type='submit';
   const status=caption('');status.setAttribute('role','status');wrap.append(l,go,status);
   wrap.onsubmit=e=>{e.preventDefault();if(!field.value.trim())return;const pane=now();if(!pane)return dismiss();submit(field.value,status,pane)};
   panel(title,caption(note),wrap,prev());field.focus();
  };
  const labels={search:ui('Find in conversation','חיפוש בשיחה'),command:ui('Run a command','הרצת פקודה'),details:ui('Session details','פרטי הסשן'),stop:ui('Stop current work','עצירת הפעולה הנוכחית'),close:ui('Close terminal…','סגירת מסוף…')};
  const menu=()=>{
   const name=caption(opening.label);name.dir='auto';
   panel(initial,name,
    action(labels.search,()=>form(labels.search,ui('Text to find','טקסט לחיפוש'),ui('Find','חיפוש'),ui('Searches the messages currently loaded in this conversation.','החיפוש בהודעות שנטענו בשיחה הזו.'),(text,status)=>{
      const matches=loadedChatMatches(main.querySelectorAll('.msg .bubble'),text);
      if(!matches.length){status.textContent=ui('No match in the loaded messages. To search earlier messages, load them first.','לא נמצאה התאמה. כדי לחפש בהודעות קודמות, יש לטעון אותן קודם.');return}
      const match=matches.at(-1);match.setAttribute('tabindex','-1');dismiss(()=>match.isConnected?match:openControl(),true);
    })),
    action(labels.command,()=>form(labels.command,ui('Command','פקודה'),ui('Review in composer','העברה לשדה ההודעה'),ui('Nothing runs until you send it.','שום דבר לא רץ עד שלוחצים על שליחה.'),(text,status,pane)=>{
      const input=commandDraft(pane,text);
      if(!input){status.textContent=ui('Commands are not available for this session right now.','אי אפשר להריץ פקודה בסשן הזה כרגע.');return}
      const focus=stageCommand(pin,input);
      if(!focus){status.textContent=ui('Keep your current draft, or clear it before adding a command.','יש טיוטה פתוחה או שדה חסום. הטיוטה נשארה ללא שינוי.');return}
      dismiss(()=>focus.isConnected?focus:openControl());
    })),
    action(labels.stop,pinnedAction(pane=>{
      if(pane.inputReach?.ok!==true||pane.alive===false){panel(labels.stop,caption(ui('This session cannot be stopped from here.','אי אפשר לעצור את הסשן הזה מכאן.')),prev());return}
      panel(labels.stop,caption(ui('The session stays open.','הסשן נשאר פתוח.')),action(ui('Stop current action','עצירת הפעולה'),pinnedAction(fresh=>{if(fresh.inputReach?.ok!==true||fresh.alive===false)return dismiss();dismiss();stopSession(pin)})),prev());
    }),ui('Keeps the session open','הסשן נשאר פתוח')),
    action(labels.details,pinnedAction(pane=>{const meta=caption(pane.meta);meta.dir='auto';const items=[];
     for(const [selector,label] of [['[data-chat-step="-1"]',ui('Previous conversation','השיחה הקודמת')],['[data-chat-step="1"]',ui('Next conversation','השיחה הבאה')],['.theme-toggle',ui('Switch appearance','החלפת תצוגה בהירה או כהה')]]){
       const target=header.querySelector(selector);if(!target||target.disabled)continue;items.push(action(label,()=>{dismiss();header.querySelector(selector)?.click()}));
     }
     const extra=el('div');extra.className='mobile-session-facts';panel(labels.details,name,meta,extra,...items,prev());takeDetails(extra)})),
    action(labels.close,pinnedAction(()=>{dispose();closeSession(pin,button)}),ui('Ends the session','מסיים את הסשן'),true)
   );
  };
  menu();dialog.showModal();button.setAttribute('aria-controls',dialog.id);button.setAttribute('aria-expanded','true');dialog.querySelector('h2')?.focus({preventScroll:true});
 };
 return ()=>{restoreDetails();dispose();button.remove()};
}
