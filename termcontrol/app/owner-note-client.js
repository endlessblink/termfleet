(() => {
  const task = new URL(location.href).searchParams.get('task');
  const url = '/api/termfleet-plan/owner-note', form=document.querySelector('form'), note=document.querySelector('textarea');
  const info=document.querySelector('[role="status"]'), list=document.querySelector('ul'), button=form.querySelector('button');
  let snapshot, pending;
  const requestOptions={credentials:'same-origin',cache:'no-store',redirect:'error'};
  async function load() {
    const res=await fetch(url+'?task='+encodeURIComponent(task),requestOptions);
    if(!res.ok)throw Error('לא ניתן לקרוא את הכרטיס.');
    const state=await res.json();
    if(state.project!=='termfleet'||state.taskId!==task)throw Error('הכרטיס לא תואם.');
    list.replaceChildren(...state.notes.map(value=>{
      const li=document.createElement('li');li.textContent=value;return li;
    }));
    snapshot=state;form.hidden=false;
    return state;
  }
  form.addEventListener('submit', async event=>{
    event.preventDefault();
    if(!snapshot || button.disabled || !note.value.trim())return;
    if(pending && note.value!==pending.note){info.textContent='קודם יש לבדוק אם ההערה הקודמת נשמרה. החזר את הטקסט הקודם ונסה שוב.';return;}
    // Keep the exact operation across an uncertain response. A stale response
    // keeps the draft and asks for a deliberate save against the refreshed card.
    pending??={project:snapshot.project,taskId:snapshot.taskId,generation:snapshot.generation,revision:snapshot.revision,note:note.value,operationId:crypto.randomUUID()};
    button.disabled=true;note.readOnly=true;
    try{
      const r=await fetch(url,{...requestOptions,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(pending)});
      if(r.status===409){
        pending=undefined;snapshot=undefined;
        await load();info.textContent='הכרטיס השתנה. הטקסט נשמר כאן. בדוק את הכרטיס לפני שמירה מחדש.';
      }else if(r.ok && (await r.json()).code==='saved'){
        pending=undefined;note.value='';info.textContent='ההערה נשמרה.';
        try{await load();}catch{snapshot=undefined;form.hidden=true;info.textContent='ההערה נשמרה. רענן כדי לראות אותה.';}
      }else{
        info.textContent='השמירה לא אומתה. לחיצה נוספת תבדוק את אותה פעולה בלי ליצור כפילות.';
      }
    }catch{info.textContent='לא קיבלתי אישור. נסה שוב בלי לשנות את הטקסט.';}
    finally{button.disabled=false;note.readOnly=false;}
  });
  load().then(()=>{info.textContent='כרטיס '+task;}).catch(()=>{info.textContent='לא ניתן לפתוח את הכרטיס. בדוק שאתה מחובר ל־TermFleet.';});
})();
