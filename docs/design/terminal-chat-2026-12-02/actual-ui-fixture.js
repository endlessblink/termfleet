// Synthetic transport for a standalone copy of the real UI. No live requests.
const previewStore = () => {
  const values = new Map();
  return { getItem:k=>values.get(String(k))??null,setItem:(k,v)=>values.set(String(k),String(v)),removeItem:k=>values.delete(String(k)),clear:()=>values.clear(),key:i=>[...values.keys()][i]??null,get length(){return values.size;} };
};
Object.defineProperty(window,'localStorage',{value:previewStore()});
Object.defineProperty(window,'sessionStorage',{value:previewStore()});
const previewHebrew=new URLSearchParams(location.search).get('lang')==='he';
for(const [key,value] of Object.entries({'termcontrol-language':previewHebrew?'he':'en','termcontrol-layout':'auto','termcontrol-theme':'dark','termcontrol-fleet-tab':'terminals','termcontrol-msg-style':'b'})) localStorage.setItem(key,value);
window.EventSource = undefined;
const now=Date.now();
const panes=[
 {id:'terminal-preview-design',sessionId:'preview-design',title:'Making terminal chat easier',project:'termfleet',provider:'codex',turn:'idle',alive:true,updatedAt:now},
 {id:'terminal-preview-recovery',sessionId:'preview-recovery',title:'Checking terminal recovery',project:'termfleet',provider:'claude',turn:'working',producing:true,alive:true,updatedAt:now-60000},
 {id:'terminal-preview-notes',sessionId:'preview-notes',title:'Organizing project notes',project:'desk',provider:'codex',turn:'idle',alive:true,updatedAt:now-120000},
 {id:'terminal-preview-hebrew',sessionId:'preview-hebrew',title:'מסדרים את סביבת העבודה',project:'ai-development',provider:'claude',turn:'idle',alive:true,updatedAt:now-180000}
];
for(const [i,title] of ['Checking saved conversations','Reviewing phone navigation','Keeping drafts while switching chats','Verifying keyboard shortcuts','Organizing finished work','Checking longer replies','Reviewing the next release','Keeping terminal identities stable'].entries())panes.push({id:`terminal-preview-extra-${i}`,sessionId:`preview-extra-${i}`,title,project:i<4?'termfleet':'workspace',provider:i%2?'claude':'codex',turn:i===0?'waiting':i===1?'working':'idle',producing:i===1,alive:true,updatedAt:now-(i+4)*60000});
panes[4].attention=true; // Native attention field, not merely a legacy "waiting" turn label.
const events=Object.fromEntries(panes.map((p,i)=>[p.id,[
 {kind:'user',text:i===3?'אפשר לעשות את השיחה ברורה ונוחה יותר?':'Make this chat easier to work in. Keep the actual app design.',at:now-120000},
 {kind:'assistant',text:i===3?'כן. נשמור על המסך והסמלים הקיימים, ונפנה יותר מקום לשיחה.':i===1?'I’m checking that each terminal returns to the correct conversation.':i===2?'The notes are organized by project. The next step is to review the open decisions.':'The conversation should be the focus. The existing terminal icons, controls, and menus stay in place.',at:now-60000}
]]));
events[panes[0].id]=previewHebrew?[
 {kind:'user',text:'השיחה עדיין עמוסה. צריך להשתמש בממשק ובסמלים האמיתיים, ולהראות גם גרסת טלפון לכל עיצוב למחשב.',at:now-180000},
 {kind:'assistant',text:'נשמור על הזהות של כל מסוף ועל כל הפעולות הקיימות. השינוי המוצע מתמקד בריווח ובסדר, כדי שאפשר יהיה לקרוא גם תשובה ארוכה בלי לאבד את המקום.\n\n### מה משתנה\n- כלי הרשימה נשארים יחד מעל השיחות.\n- התשובות מקבלות רוחב קריאה מוגבל ומרווח ברור ביניהן.\n- בטלפון, סמל המסוף והכותרת מופיעים באותה שורה.\n\n### מה נשאר לבדיקה\nזו תצוגה מקדימה עם שיחות לדוגמה. עדיין צריך לבדוק אותה בשימוש אמיתי אחרי אישור העיצוב. הטיוטה שייכת לשיחה שבה נכתבה, גם כשעוברים למסוף אחר.',at:now-120000},
 {kind:'user',text:'חשוב שגם השיחות הארוכות יהיו נוחות, ולא רק דוגמה של שני משפטים.',at:now-60000},
 {kind:'assistant',text:'הוספתי רשימה מלאה ותשובה ארוכה כדי לבדוק את הצפיפות. אפשר לעבור לשיחה אחרת ולחזור: הטיוטה והסמל נשמרים.\n\nהפעולות נשארות במקומות המוכרים — תפריט ההודעה, צירוף קובץ, הקלטה ושליחה. התצוגה הזו מבודדת ואינה שולחת דבר למסופים הפעילים.',at:now-30000}
]:[
 {kind:'user',text:'The chat is still overwhelming. Use the actual interface and terminal icons, and include a phone version with every desktop design.',at:now-180000},
 {kind:'assistant',text:'The proposal keeps each terminal’s identity and its existing controls. It changes spacing and hierarchy so that a longer answer can be read without competing with the surrounding interface.\n\n### What changes\n- The list tools stay together above the conversations.\n- Replies have a readable width and clear space between turns.\n- On the phone, the terminal icon and title share one line.\n\n### What still needs checking\nThis is a preview with sample conversations. Real use still needs checking after design approval. A draft belongs to the conversation where it was written, including when you switch to another terminal.',at:now-120000},
 {kind:'user',text:'Make sure longer conversations are comfortable too, not just a two-sentence sample.',at:now-60000},
 {kind:'assistant',text:'The preview now includes a populated list and a longer reply to expose crowding. You can switch conversations and return: the draft and terminal identity remain attached to the same conversation.\n\nThe existing message menu, attachment, recording and send controls remain available. This preview is isolated and cannot send anything to your running terminals.',at:now-30000}
];

// v4 chat preview: a Hebrew terminal conversation with work steps and a waiting question.
if(previewHebrew){events[panes[3].id]=[
 {kind:'user',text:'מה המצב?',at:now-900000},
 {kind:'assistant',text:'סיימתי את פרק 2. הכתוביות שם היו תקינות.',at:now-880000},
 {kind:'user',text:'תתקן את התזמון של הכתוביות בפרק 3',at:now-300000},
 {kind:'tool',name:'Read',summary:'subtitles/ep03.srt',at:now-290000},
 {kind:'tool',name:'Bash',summary:'npm run sync-check ep03',at:now-280000},
 {kind:'tool',name:'Edit',summary:'src/sync.ts',at:now-270000},
 {kind:'assistant',text:'מצאתי את הבעיה: הכתוביות מקדימות בחצי שנייה מהדקה השנייה.\n\nאפשר להריץ בדיקה על כל הפרק כדי לוודא שהתיקון תופס בכל המקומות.',at:now-260000}
];panes[3].attention=true;}
window.__previewAsk=previewHebrew?{[panes[3].id]:{id:'ask-preview-1',kind:'question',title:'להריץ את הבדיקה על כל הפרק?',detail:'זה ייקח בערך דקה.',options:[{key:'1',label:'כן, להריץ'},{key:'2',label:'כן, ולא לשאול שוב'},{key:'3',label:'לא, רק לתקן'}]}}:{};
window.__previewRequests=[];
window.fetch=async(input,options={})=>{
  const url=new URL(typeof input==='string'?input:input.url,location.href);
  const method=options.method||'GET';
  window.__previewRequests.push({path:url.pathname,method});
  let data={ok:true,bots:[],groups:[],panes:[],folders:[],skills:[],routines:[],asks:[],items:[]};
  if(url.pathname==='/api/panes')data={daemon:true,panes,view:'manual',usage:{providers:[
    {id:'codex',label:'Codex',known:true,windows:[{kind:'fiveHour',remainingPercent:72,resetsAt:now+3600000}],observedAt:now},
    {id:'claude',label:'Claude',known:true,windows:[{kind:'fiveHour',remainingPercent:44,resetsAt:now+7200000}],observedAt:now}
  ]}};
  else if(url.pathname==='/api/feed'){
    const pane=panes.find(p=>p.id===url.searchParams.get('pane'))||panes[0];
    data={pane,events:events[pane.id],reachedStart:true,producing:!!pane.producing,...(window.__previewAsk[pane.id]?{ask:window.__previewAsk[pane.id]}:{})};
  }else if(url.pathname==='/api/send'){
    const body=JSON.parse(options.body||'{}');
    const id=body.pane||body.id||panes[0].id;
    if(events[id])events[id].push({kind:'user',text:body.text||body.message||'(preview message)',at:Date.now()});
    data={ok:true,delivered:true};
    document.getElementById('preview-safety').textContent='Preview only · message stored in this tab, not sent to a terminal';
  }else if(method!=='GET'&&!['/api/visit','/api/usage'].includes(url.pathname)){
    return new Response(JSON.stringify({error:'This action is unavailable in the design preview. No live data was changed.'}),{status:409,headers:{'content-type':'application/json'}});
  }
  return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
};
// Open the selected sample through the app's normal route; never call private UI functions.
if(!location.hash){
  const openSample=new MutationObserver(()=>{
    const row=document.querySelector('.pane[data-id="terminal-preview-design"]');
    if(row){openSample.disconnect();row.click();}
  });
  openSample.observe(document.body,{childList:true,subtree:true});
}
