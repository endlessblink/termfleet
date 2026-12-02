// Synthetic transport for a standalone copy of the real UI. No live requests.
const previewStore = () => {
  const values = new Map();
  return { getItem:k=>values.get(String(k))??null,setItem:(k,v)=>values.set(String(k),String(v)),removeItem:k=>values.delete(String(k)),clear:()=>values.clear(),key:i=>[...values.keys()][i]??null,get length(){return values.size;} };
};
Object.defineProperty(window,'localStorage',{value:previewStore()});
Object.defineProperty(window,'sessionStorage',{value:previewStore()});
for(const [key,value] of Object.entries({'termcontrol-language':'en','termcontrol-layout':'rtl','termcontrol-theme':'dark','termcontrol-fleet-tab':'terminals','termcontrol-msg-style':'b'})) localStorage.setItem(key,value);
window.EventSource = undefined;
const now=Date.now();
const panes=[
 {id:'terminal-preview-design',sessionId:'preview-design',title:'Making terminal chat easier',project:'termfleet',provider:'codex',turn:'idle',alive:true,updatedAt:now},
 {id:'terminal-preview-recovery',sessionId:'preview-recovery',title:'Checking terminal recovery',project:'termfleet',provider:'claude',turn:'working',producing:true,alive:true,updatedAt:now-60000},
 {id:'terminal-preview-notes',sessionId:'preview-notes',title:'Organizing project notes',project:'desk',provider:'codex',turn:'idle',alive:true,updatedAt:now-120000},
 {id:'terminal-preview-hebrew',sessionId:'preview-hebrew',title:'מסדרים את סביבת העבודה',project:'ai-development',provider:'claude',turn:'idle',alive:true,updatedAt:now-180000}
];
const events=Object.fromEntries(panes.map((p,i)=>[p.id,[
 {kind:'user',text:i===3?'אפשר לעשות את השיחה ברורה ונוחה יותר?':'Make this chat easier to work in. Keep the actual app design.',at:now-120000},
 {kind:'assistant',text:i===3?'כן. נשמור על המסך והסמלים הקיימים, ונפנה יותר מקום לשיחה.':i===1?'I’m checking that each terminal returns to the correct conversation.':i===2?'The notes are organized by project. The next step is to review the open decisions.':'The conversation should be the focus. The existing terminal icons, controls, and menus stay in place.',at:now-60000}
]]));
window.__previewRequests=[];
window.fetch=async(input,options={})=>{
  const url=new URL(typeof input==='string'?input:input.url,location.href);
  const method=options.method||'GET';
  window.__previewRequests.push({path:url.pathname,method});
  let data={ok:true,bots:[],groups:[],panes:[],folders:[],skills:[],routines:[],asks:[],items:[]};
  if(url.pathname==='/api/panes')data={daemon:true,panes,view:'manual'};
  else if(url.pathname==='/api/feed'){
    const pane=panes.find(p=>p.id===url.searchParams.get('pane'))||panes[0];
    data={pane,events:events[pane.id],reachedStart:true,producing:!!pane.producing};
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
