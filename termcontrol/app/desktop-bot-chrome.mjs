export const usesQuietDesktopChrome=(body=globalThis.document?.body,media=globalThis.matchMedia)=>
  Boolean(body?.dataset.desktopCreate && media?.('(min-width:761px)').matches);
export function renderQuietDesktopStatus(title,bot,busy,t){
  let label=title.querySelector('.desktop-bot-state');
  const names=title.querySelector('.bot-names');
  if(!names)return;
  if(!label){label=title.ownerDocument.createElement('span');label.className='desktop-bot-state';names.append(label);}
  const needs=bot.state==='needs-you',failed=bot.state==='failed';
  const text=needs?t('Needs you','צריך אותך'):failed?t('Needs attention','דורש בדיקה'):busy?t('Working now','עובד עכשיו'):'';
  if(label.textContent!==text)label.textContent=text;
  label.hidden=!text;
  label.dataset.tone=needs||failed?'attention':'working';
}
export function wireQuietDesktopMenu(menu,anchor,close){
  const items=[...menu.querySelectorAll('[role=menuitem]')];
  if(!items.length)return;
  menu.dataset.quiet='1';
  anchor.setAttribute('aria-expanded','true');
  anchor.setAttribute('aria-controls',menu.id);
  items[0].focus({preventScroll:true});
  menu.addEventListener('keydown',event=>{
    const i=items.indexOf(menu.ownerDocument.activeElement);
    let next=-1;
    if(event.key==='ArrowDown')next=(i+1)%items.length;
    if(event.key==='ArrowUp')next=i<=0?items.length-1:i-1;
    if(event.key==='Home')next=0;
    if(event.key==='End')next=items.length-1;
    if(next>=0){event.preventDefault();items[next].focus();return}
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();anchor.focus()}
  });
}
