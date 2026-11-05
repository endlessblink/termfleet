import {expect, test} from '@playwright/test';
import {acceptGridFeedStatus} from '../src/lib/gridFeedStatus';

test('feed replies cannot rebind an attachment or reverse a newer disconnect', () => {
  const disconnected = {version:1 as const,id:'private',feedId:'11111111-1111-4111-8111-111111111111',sequence:8,state:'disconnected' as const};
  for (const value of [
    {...disconnected,sequence:7,state:'connected'},
    {...disconnected,state:'connected'},
    {...disconnected,id:'other'},
    {...disconnected,feedId:'22222222-2222-4222-8222-222222222222',sequence:9,state:'connected'},
    {...disconnected,sequence:Number.MAX_SAFE_INTEGER+1},
    {...disconnected,version:2},
  ]) expect(acceptGridFeedStatus(value,'private',disconnected)).toBeNull();
  expect(acceptGridFeedStatus({...disconnected,sequence:9,state:'connected'},'private',disconnected)?.state).toBe('connected');
});

test('the actual canvas keeps output disconnection visible through local frames and provider activity', async ({page}) => {
  test.setTimeout(90_000);
  await page.route('**/__grid-feed-fixture', route => route.fulfill({contentType:'text/html', body:'<html><body><div id="fixture" style="width:640px;height:360px"></div></body></html>'}));
  await page.goto('http://127.0.0.1:5177/__grid-feed-fixture');
  await page.evaluate(async () => {
    const fixture:any = {calls:[], statuses:[], state:'disconnected', sequence:1, fail:false, channel:null};
    (window as any).__gridFeedFixture = fixture;
    let callback = 0;
    (window as any).__TAURI_INTERNALS__ = {
      transformCallback:() => ++callback, unregisterCallback:() => {},
      invoke:async (command:string,args:any={}) => {
        fixture.calls.push(command);
        if(command==='daemon_ensure_running') return {reachable:true};
        if(command==='daemon_ensure_session') return {id:args.id,reused:true,cols:80,rows:24};
        if(command==='grid_attach') {fixture.token=args.attachToken;return null;}
        if(command==='grid_subscribe_diffs') {fixture.channel=args.onDiff;return null;}
        if(command==='grid_feed_status') {
          if(fixture.hold) return new Promise(resolve => {fixture.pendingAt=performance.now();fixture.release=resolve;});
          if(fixture.fail) throw Error('private status read unavailable');
          return {version:1,id:args.id,feedId:fixture.feedId ?? '11111111-1111-4111-8111-111111111111',sequence:fixture.sequence,state:fixture.state};
        }
        if(command==='daemon_list_session_events') return [];
        if(command==='grid_revision') return 1;
        if(command==='grid_snapshot') return JSON.stringify({cols:2,rows:1,displayOffset:0,cursor:{col:0,line:0},cursorVisible:false,altScreen:false,cells:[[{c:'',fg:'#ffffff',bg:'#000000'},{c:'',fg:'#ffffff',bg:'#000000'}]]});
        return null;
      },
    };
    const {React,createRoot,TerminalCanvas} = await import('/tests/fixtures/grid-feed-browser.tsx');
    const root=createRoot(document.getElementById('fixture'));
    fixture.root=root;
    root.render(React.createElement(TerminalCanvas,{sessionId:'private-output',tabId:'private-tab',paneId:'private-pane',onStatus:(status:string)=>fixture.statuses.push(status)}));
  });
  await expect.poll(() => page.evaluate(() => (window as any).__gridFeedFixture.calls.filter((call:string)=>call==='grid_subscribe_diffs').length)).toBe(1);
  expect(await page.evaluate(() => (window as any).__gridFeedFixture.statuses)).not.toContain('failed');
  const notice=page.getByTestId('terminal-feed-status');
  await expect(notice).toContainText('Terminal output disconnected', {timeout:10_000});
  await page.evaluate(async () => {
    const fixture=(window as any).__gridFeedFixture;
    const {useWorkspaceStore}=await import('/tests/fixtures/grid-feed-browser.tsx');
    useWorkspaceStore.setState({tabs:[{id:'private-tab',terminals:[{id:'private-output',paneId:'private-pane',status:'running',statusSummary:{status:'working',confidence:'high',updatedAt:Date.now()}}]}]});
    const frame=new ArrayBuffer(17);const view=new DataView(frame);
    view.setUint8(0,2);view.setUint16(1,2,true);view.setUint16(3,1,true);
    fixture.channel.onmessage(frame);
    window.dispatchEvent(new Event('resize'));
  });
  await expect(notice).toContainText('Terminal output disconnected');
  await page.evaluate(() => {(window as any).__gridFeedFixture.fail=true;});
  await expect(notice).toContainText('unverified', {timeout:5_000});
  await page.evaluate(() => {const fixture=(window as any).__gridFeedFixture;fixture.fail=false;fixture.state='connected';fixture.sequence=2;});
  await expect(notice).toHaveCount(0,{timeout:5_000});
  await page.evaluate(() => {const f=(window as any).__gridFeedFixture;f.state='disconnected';f.sequence=3;});
  await expect(notice).toContainText('disconnected',{timeout:5_000});
  await page.evaluate(() => {const f=(window as any).__gridFeedFixture;f.state='connected';f.sequence=2;});
  await expect(notice).toContainText('unverified',{timeout:5_000});
  const beforeWrongFeed=await page.evaluate(() => (window as any).__gridFeedFixture.calls.filter((c:string)=>c==='grid_feed_status').length);
  await page.evaluate(() => {const f=(window as any).__gridFeedFixture;f.sequence=4;f.feedId='22222222-2222-4222-8222-222222222222';});
  await expect(notice).toContainText('unverified');
  // Give the actual idle timer a chance to read the wrong lifetime too.
  await expect.poll(() => page.evaluate(() => (window as any).__gridFeedFixture.calls.filter((c:string)=>c==='grid_feed_status').length)).toBeGreaterThan(beforeWrongFeed);
  await expect(notice).toContainText('unverified');
  await page.evaluate(() => {const f=(window as any).__gridFeedFixture;f.feedId=undefined;f.sequence=5;});
  await expect(notice).toHaveCount(0,{timeout:5_000});
  await page.evaluate(() => {(window as any).__gridFeedFixture.hold=true;});
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__gridFeedFixture.release))).toBe(true);
  const heldCount=await page.evaluate(() => (window as any).__gridFeedFixture.calls.filter((c:string)=>c==='grid_feed_status').length);
  await expect(notice).toContainText('unverified',{timeout:8_000});
  await expect.poll(() => page.evaluate(() => performance.now()-(window as any).__gridFeedFixture.pendingAt),{timeout:8_000}).toBeGreaterThan(4600);
  expect(await page.evaluate(() => (window as any).__gridFeedFixture.calls.filter((c:string)=>c==='grid_feed_status').length)).toBe(heldCount);
  await page.evaluate(async () => {const f=(window as any).__gridFeedFixture;f.release({version:1,id:'private-output',feedId:'11111111-1111-4111-8111-111111111111',sequence:5,state:'connected'});await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
  await expect(notice).toContainText('unverified',{timeout:500});
  // Only a subsequent fresh read may verify connectivity after the stale reply.
  await expect.poll(() => page.evaluate(() => (window as any).__gridFeedFixture.calls.filter((c:string)=>c==='grid_feed_status').length)).toBeGreaterThan(heldCount);
  await page.evaluate(() => {const f=(window as any).__gridFeedFixture;f.hold=false;f.release({version:1,id:'private-output',feedId:'11111111-1111-4111-8111-111111111111',sequence:5,state:'connected'});});
  await expect(notice).toHaveCount(0);
  // An old attachment's delayed successful read cannot clear the new pane's gap.
  await page.evaluate(() => {(window as any).__gridFeedFixture.hold=true;});
  await expect.poll(() => page.evaluate(() => (window as any).__gridFeedFixture.calls.filter((c:string)=>c==='grid_feed_status').length)).toBeGreaterThan(heldCount+1);
  await page.evaluate(async () => {
    const f=(window as any).__gridFeedFixture;
    f.oldRelease=f.release;f.hold=false;f.state='disconnected';f.sequence=7;
    const {React,TerminalCanvas}=await import('/tests/fixtures/grid-feed-browser.tsx');
    f.root.render(React.createElement(TerminalCanvas,{sessionId:'private-rebound',tabId:'private-tab',paneId:'private-pane',onStatus:(status:string)=>f.statuses.push(status)}));
  });
  await expect(notice).toContainText('disconnected',{timeout:5_000});
  await page.evaluate(() => (window as any).__gridFeedFixture.oldRelease({version:1,id:'private-output',feedId:'11111111-1111-4111-8111-111111111111',sequence:999,state:'connected'}));
  await expect(notice).toContainText('disconnected');
  const proof=await page.evaluate(() => {const f=(window as any).__gridFeedFixture;return {calls:f.calls,statuses:f.statuses};});
  expect(proof.statuses).not.toContain('failed');
  expect(proof.calls.filter((call:string)=>call==='daemon_ensure_session')).toHaveLength(2);
  expect(proof.calls.filter((call:string)=>call==='daemon_ensure_running')).toHaveLength(2);
  expect(proof.calls.some((call:string)=>/restore|resume|kill/.test(call))).toBe(false);
  await page.evaluate(() => (window as any).__gridFeedFixture.root.unmount());
});
