import { expect, test } from '@playwright/test';
import { attachScopedRuntime, scopedRuntimeForSession } from '../src/lib/scopedRuntime';
const tabId='11111111-1111-4111-8111-111111111111';
const target=`terminal-${tabId}-22222222-2222-4222-8222-222222222222`;
const binding={targetPaneId:target,runtimeRunId:'run-123',authorityId:'authority',creationRequestId:'request-123',policySha256:'a'.repeat(64)};

test('scoped runtime reconnect only inventories the exact existing run and never creates a shell',async()=>{
  const calls:string[]=[];
  const result=await attachScopedRuntime(binding,target,async name=>{calls.push(name);return [{id:target,runtimeRunId:'run-123',cols:100,rows:30,lastExit:null}];});
  expect(result).toEqual({id:target,reused:true,cols:100,rows:30});
  expect(calls).toEqual(['daemon_list_sessions']);
});

for(const variant of ['missing','other-run','duplicate','wrong-target','malformed','ended','inventory-error']){
  test(`scoped attach refuses ${variant} without ordinary startup or fallback`,async()=>{
    const calls:string[]=[];
    const current=variant==='malformed'?{...binding,policySha256:'bad'}:binding;
    await expect(attachScopedRuntime(current,variant==='wrong-target'?'other-target':target,async name=>{
      calls.push(name);
      if(variant==='inventory-error')throw Error('unavailable');
      const session={id:target,runtimeRunId:variant==='other-run'?'unrelated':binding.runtimeRunId,lastExit:variant==='ended'?{code:0}:null};
      return variant==='missing'?[]:variant==='duplicate'?[session,session]:[session];
    })).rejects.toThrow();
    expect(calls.every(name=>name==='daemon_list_sessions')).toBe(true);
  });
}

test('binding lookup uses owning tab and preserves malformed binding as refusal evidence',()=>{
  const tabs=[{id:tabId,scopedRuntime:binding}];
  expect(scopedRuntimeForSession(tabs,target)).toEqual(binding);
  expect(scopedRuntimeForSession(JSON.parse(JSON.stringify(tabs)),target)).toEqual(binding);
  expect(scopedRuntimeForSession([{id:tabId,scopedRuntime:null}],target)).toBe(null);
  expect(scopedRuntimeForSession([{id:tabId}],target)).toBe(undefined);
  expect(scopedRuntimeForSession(tabs,'unrelated')).toBe(undefined);
});
