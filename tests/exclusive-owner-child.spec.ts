import {expect,test} from '@playwright/test';
import {parseExclusiveOwnerChild} from '../src/lib/exclusiveOwnerChild';
import {attachScopedRuntime} from '../src/lib/scopedRuntime';

test('owner spool fields cannot smuggle a prompt, fallback command or mismatched pane',()=>{
  const r={version:5,kind:'owner-exclusive-launch-v1',requestId:'request-1234',botId:'bot',assignmentId:'assignment',callerReceiptRef:'a'.repeat(64),coreSha256:'b'.repeat(64),tabId:'11111111-1111-4111-8111-111111111111',paneId:'terminal-11111111-1111-4111-8111-111111111111-22222222-2222-4222-8222-222222222222',projectId:'project',cwd:'/private',createdAt:Date.now()};
  expect(parseExclusiveOwnerChild(JSON.stringify(r)).kind).toBe('owner');
  for(const change of [{task:'injected'},{command:'shell'},{proof:{}},{version:4},{kind:'scoped-helper'},{callerReceiptRef:'bad'},{tabId:'33333333-3333-4333-8333-333333333333'},{createdAt:0}]){
    expect(parseExclusiveOwnerChild(JSON.stringify({...r,...change})).kind).toBe('invalid');
  }
});

test('a restored ready owner binding only reads the exact live native run',async()=>{
  const target='terminal-11111111-1111-4111-8111-111111111111-22222222-2222-4222-8222-222222222222';
  const binding={kind:'owner-exclusive-v1',state:'ready',targetPaneId:target,creationRequestId:'request-1234',assignmentId:'assignment',botId:'bot',coreSha256:'a'.repeat(64),authorityId:'authority',runtimeRunId:'33333333-3333-4333-8333-333333333333'};
  for(const inventory of [[],[{id:target,runtimeRunId:'other',managedAgentProvider:'codex',pid:123,lastExit:null}],
    [{id:target,runtimeRunId:binding.runtimeRunId,managedAgentProvider:'codex',pid:123,lastExit:0}],
    [{id:target,runtimeRunId:binding.runtimeRunId,managedAgentProvider:'codex',pid:123}]]){
    const calls:any[]=[];
    await expect(attachScopedRuntime(binding,target,async(name,args)=>{calls.push({name,args});return inventory;})).rejects.toThrow();
    expect(calls).toEqual([{name:'daemon_list_sessions',args:{existingOnly:true}}]);
  }
});

for(const renderer of ['canvas','hook'])test(`mounting a pending owner card through ${renderer} cannot start a keeper or a shell`,async({page})=>{
  test.setTimeout(120_000);
  await page.route('**/__pending-owner-fixture',route=>route.fulfill({contentType:'text/html',body:'<html><body><div id="fixture" style="width:640px;height:360px"></div></body></html>'}));
  await page.goto('http://127.0.0.1:5177/__pending-owner-fixture');
  await page.evaluate(async(renderer)=>{
    const f:any={calls:[],statuses:[]};(window as any).__pendingOwner=f;
    let callback=0;(window as any).__TAURI_INTERNALS__={transformCallback:()=>++callback,unregisterCallback:()=>{},invoke:async(name:string)=>{f.calls.push(name);return name==='daemon_ensure_running'?{reachable:true,mode:'externalDaemon'}:null;}};
    const {React,createRoot,TerminalCanvas,useWorkspaceStore,usePty}=await import('/tests/fixtures/exclusive-owner-browser.ts');
    const runtime='terminal-11111111-1111-4111-8111-111111111111-22222222-2222-4222-8222-222222222222';
    useWorkspaceStore.setState({tabs:[{id:'11111111-1111-4111-8111-111111111111',title:'Pending owner',emoji:'↳',color:'#4fb6a8',groupId:null,activePaneId:'22222222-2222-4222-8222-222222222222',splitLayout:{id:'22222222-2222-4222-8222-222222222222',type:'terminal'},terminals:[],scopedRuntime:{kind:'owner-exclusive-v1',state:'pending',targetPaneId:runtime,creationRequestId:'request-123',assignmentId:'assignment',botId:'bot',coreSha256:'a'.repeat(64)}}]});
    f.root=createRoot(document.getElementById('fixture'));
    const terminal:any={onData:()=>({dispose(){}}),reset(){},write(){}};
    function Hook(){usePty({terminal,runtimeSessionId:runtime,onStatus:(status:string)=>f.statuses.push(status)});return null;}
    f.root.render(renderer==='hook'?React.createElement(Hook):React.createElement(TerminalCanvas,{sessionId:runtime,tabId:'11111111-1111-4111-8111-111111111111',paneId:'22222222-2222-4222-8222-222222222222',onStatus:(status:string)=>f.statuses.push(status)}));
  },renderer);
  await expect.poll(()=>page.evaluate(()=>(window as any).__pendingOwner.statuses.includes('failed'))).toBe(true);
  const calls=await page.evaluate(()=>(window as any).__pendingOwner.calls);
  expect(calls.filter((name:string)=>/ensure|pty_create|spawn/.test(name))).toEqual([]);
  await page.evaluate(()=>(window as any).__pendingOwner.root.unmount());
});

async function setupOwnerPoller(page:any,mode='success'){
  await page.route('**/__owner-child-fixture',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('http://127.0.0.1:5177/__owner-child-fixture');
  await page.evaluate(async(mode)=>{
    const tabId='11111111-1111-4111-8111-111111111111',paneUuid='22222222-2222-4222-8222-222222222222';
    const request={version:5,kind:'owner-exclusive-launch-v1',requestId:'owner-request-123',botId:'private-bot',assignmentId:'private-assignment',callerReceiptRef:'b'.repeat(64),coreSha256:'a'.repeat(64),tabId,paneId:`terminal-${tabId}-${paneUuid}`,projectId:'private-project',cwd:'/private/project',createdAt:Date.now()};
    const f:any={request,calls:[],results:[],taken:false,disk:null,pendingAtLaunch:null};
    (window as any).__ownerChild=f;
    let callback=0;
    (window as any).__TAURI_INTERNALS__={transformCallback:()=>++callback,unregisterCallback:()=>{},invoke:async(name:string,args:any={})=>{
      f.calls.push(name);
      if(name==='child_requests_take'){f.listenerArgs=args;if(f.taken&&!f.replay)return[];f.taken=true;f.replay=false;return[JSON.stringify(request)];}
      if(name==='child_request_complete'){f.results.push(JSON.parse(args.result));return null;}
      if(name==='workspace_layout_save'){if(mode==='save-error')throw Error('private disk save failed');f.disk=args.contents;return null;}
      if(name==='workspace_layout_load'){
        if(mode==='missing-disk')return null;
        if(mode==='read-error')throw Error('private disk read failed');
        if(mode==='stale-disk')return JSON.stringify({...JSON.parse(f.disk),tabs:[]});
        if(mode==='delayed-disk')await new Promise(resolve=>{f.releaseCheckpoint=resolve;});
        if(mode==='project-before')f.store.setState({groups:[]});
        return f.disk;
      }
      if(name==='daemon_exclusive_owner_launch'){
        f.pendingAtLaunch=JSON.parse(JSON.stringify(f.store.getState().tabs.find((tab:any)=>tab.id===tabId)));
        f.diskAtLaunch=JSON.parse(f.disk);
        if(mode==='lost-ack')throw Error('private acknowledgement lost after native attempt');
        if(mode==='project-after')f.store.setState({groups:[]});
        return {version:1,authorityId:'private-authority',requestId:request.requestId,assignmentId:request.assignmentId,coreSha256:request.coreSha256,tabId,paneId:request.paneId,projectId:request.projectId,cwd:request.cwd,runtimeRunId:'33333333-3333-4333-8333-333333333333',managedAgent:{version:1,provider:'codex',task:'Host exact private frame'},argvSubmitted:true,received:false};
      }
      return null;
    }};
    const {useWorkspaceStore,startChildRequestLoop}=await import('/tests/fixtures/exclusive-owner-browser.ts');
    f.store=useWorkspaceStore;
    const current=useWorkspaceStore.getState();
    useWorkspaceStore.setState({tabs:[],groups:[{id:request.projectId,projectRoot:request.cwd,name:'Private project'}],canvasState:{...current.canvasState,nodes:[]},hydrating:false});
    startChildRequestLoop();
  },mode);
}

test('the actual poller checkpoints a visible pending owner card before one native launch',async({page})=>{
  await setupOwnerPoller(page);
  await expect.poll(()=>page.evaluate(()=>(window as any).__ownerChild.calls.filter((name:string)=>name==='daemon_exclusive_owner_launch').length),{timeout:8_000}).toBe(1);
  const proof=await page.evaluate(()=>{const f=(window as any).__ownerChild;return{pending:f.pendingAtLaunch,disk:f.diskAtLaunch,request:f.request,calls:f.calls,results:f.results,tabs:f.store.getState().tabs};});
  expect(proof.pending.unstarted).toBe(true);
  expect(await page.evaluate(()=>(window as any).__ownerChild.listenerArgs)).toEqual({projectLaunchVersion:2,ownerExclusiveLaunchVersion:1});
  expect(proof.pending.scopedRuntime.state).toBe('pending');
  expect(proof.disk.tabs.filter((tab:any)=>tab.id===proof.request.tabId)).toHaveLength(1);
  await expect.poll(()=>page.evaluate(()=>(window as any).__ownerChild.results.length)).toBe(1);
  expect(await page.evaluate(()=>(window as any).__ownerChild.store.getState().tabs[0].scopedRuntime.state)).toBe('ready');
  expect(proof.calls.some((name:string)=>/ensure|write_session|spawn_prepared/.test(name))).toBe(false);
});

for(const mode of ['save-error','missing-disk','read-error','stale-disk','project-before','project-after','lost-ack'])test(`actual owner poller retains a pending card on ${mode} without fallback`,async({page})=>{
  await setupOwnerPoller(page,mode);
  await expect.poll(()=>page.evaluate(()=>(window as any).__ownerChild.results.length),{timeout:10_000}).toBe(1);
  const proof=await page.evaluate(()=>{const f=(window as any).__ownerChild;return{calls:f.calls,result:f.results[0],tabs:f.store.getState().tabs};});
  expect(proof.result.ok).toBe(false);
  expect(proof.result.reconciliationRequired).toBe(true);
  expect(proof.tabs).toHaveLength(1);
  expect(proof.tabs[0].scopedRuntime.state).toBe('pending');
  expect(proof.calls.filter((n:string)=>n==='daemon_exclusive_owner_launch')).toHaveLength(['lost-ack','project-after'].includes(mode)?1:0);
  expect(proof.calls.some((n:string)=>/ensure|write_session|spawn_prepared/.test(n))).toBe(false);
  if(mode==='lost-ack'){
    await page.evaluate(()=>{(window as any).__ownerChild.replay=true;});
    await expect.poll(()=>page.evaluate(()=>(window as any).__ownerChild.results.length)).toBe(2);
    expect(await page.evaluate(()=>(window as any).__ownerChild.calls.filter((n:string)=>n==='daemon_exclusive_owner_launch').length)).toBe(1);
  }
});

test('a delayed authoritative checkpoint cannot launch work before readback',async({page})=>{
  await setupOwnerPoller(page,'delayed-disk');
  await expect.poll(()=>page.evaluate(()=>Boolean((window as any).__ownerChild.releaseCheckpoint))).toBe(true);
  expect(await page.evaluate(()=>(window as any).__ownerChild.calls.filter((n:string)=>n==='daemon_exclusive_owner_launch').length)).toBe(0);
  await page.evaluate(()=>(window as any).__ownerChild.releaseCheckpoint());
  await expect.poll(()=>page.evaluate(()=>(window as any).__ownerChild.results[0]?.ok)).toBe(true);
  expect(await page.evaluate(()=>(window as any).__ownerChild.results[0].received)).toBe(false);
});
