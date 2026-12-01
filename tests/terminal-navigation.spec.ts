import {test,expect} from '@playwright/test';
import {
  RecentTerminalCycle,
  adjacentTerminalInList,
  digitShortcutIndex,
  groupJumpTarget,
  isTerminalNavigationShortcut,
  orderedMapTerminalBuckets,
  recentTerminalIds,
  sortedGroupNodeOrder,
  terminalAttentionTargets,
} from '../src/lib/terminalNavigation';
import type {CanvasNode, Group, Tab} from '../src/lib/types';
const tab=(id:string,lastUsedAt?:number, status?:string,at=10) => ({id,lastUsedAt,activePaneId:id,terminals:status?[{paneId:id,status:'running',statusSummary:{task:'Fixture task',path:'/fixture',now:'Fixture step',status,confidence:'high',updatedAt:at,completedByCommand:status==='done'}}]:[]}) as Tab;
test('MRU ignores background updates and preserves unknown order',()=>{
 const tabs=[tab('unknown'),tab('a',20),tab('b',30),tab('unknown2')];
 expect(recentTerminalIds(tabs)).toEqual(['b','a','unknown','unknown2']);
 tabs[0].terminals=[{paneId:'unknown',activityUpdatedAt:999999}] as Tab['terminals'];
 expect(recentTerminalIds(tabs)).toEqual(['b','a','unknown','unknown2']);
});
test('held cycle goes back and forth, ignores new focus order, and prunes closed tabs',()=>{
 const c=new RecentTerminalCycle();const tabs=[tab('a',30),tab('b',20),tab('c',10)];
 expect(c.next(tabs,'a',1)).toBe('b');tabs[1].lastUsedAt=100;
 expect(c.next(tabs,'b',1)).toBe('c');expect(c.next(tabs,'c',-1)).toBe('b');
 expect(c.next([tabs[0],tabs[2]],'b',1)).toBe('a');
 expect(c.next([],'a',1)).toBeNull();c.reset();expect(c.next([tab('only')],'only',-1)).toBe('only');
});
test('attention prioritizes reported waiting, excludes silence and acknowledged completions',()=>{
 const tabs=[tab('done',1,'done'),tab('waiting',2,'waiting'),tab('idle',3,'idle')];
 expect(terminalAttentionTargets(tabs).map(t=>t.tabId)).toEqual(['waiting','done']);
 tabs[0].terminals[0].reviewedCompletionAt=10;
 expect(terminalAttentionTargets(tabs).map(t=>t.tabId)).toEqual(['waiting']);
 tabs[1].terminals[0].statusSummary!.status='working';
 expect(terminalAttentionTargets(tabs)).toEqual([]);
 tabs[0].terminals[0].statusSummary!.updatedAt=20;
 expect(terminalAttentionTargets(tabs).map(t=>t.tabId)).toEqual(['done']);
 tabs[0].terminals[0].status='exited';expect(terminalAttentionTargets(tabs)).toEqual([]);
});
test('window cycle controllers do not share mutable history',()=>{
 const a=new RecentTerminalCycle(),b=new RecentTerminalCycle();const tabs=[tab('a',30),tab('b',20),tab('c',10)];
 expect(a.next(tabs,'a',1)).toBe('b');tabs[2].lastUsedAt=40;
 expect(b.next(tabs,'a',1)).toBe('c');expect(a.next(tabs,'b',1)).toBe('c');
});

test('explicit approvals lead, completion events are stable across text refresh and conversation changes',()=>{
 const done=tab('done',1,'idle',100);done.terminals[0].statusSummary!.completedAt=50;done.terminals[0].statusSummary!.sessionId='old';
 const waiting=tab('question',2,'waiting');const approval=tab('approval',3,'waiting');approval.terminals[0].statusSummary!.waitingReason='approval';
 expect(terminalAttentionTargets([done,waiting,approval]).map(t=>t.kind)).toEqual(['approval','waiting','completed']);
 done.terminals[0].reviewedCompletionAt=50;done.terminals[0].reviewedCompletionSessionId='old';
 expect(terminalAttentionTargets([done])).toEqual([]);
 done.terminals[0].statusSummary!.updatedAt=999;expect(terminalAttentionTargets([done])).toEqual([]);
 done.terminals[0].statusSummary!.sessionId='new';expect(terminalAttentionTargets([done])).toHaveLength(1);
});

test('list navigation moves up and down in sidebar order and wraps', () => {
  const tabs = [
    { id: 't1', title: 'Alpha', groupId: 'g1', activePaneId: 'p1', terminals: [] },
    { id: 't2', title: 'Beta', groupId: 'g1', activePaneId: 'p2', terminals: [] },
    { id: 't3', title: 'Gamma', groupId: 'g2', activePaneId: 'p3', terminals: [] },
  ] as unknown as Tab[];
  const groups = [
    { id: 'g1', name: 'Group 1', color: '#fff' },
    { id: 'g2', name: 'Group 2', color: '#fff' },
  ] as Group[];
  const nodes = [
    { id: 'n1', type: 'terminal', terminalTabId: 't1', x: 0, y: 0, width: 300, height: 200 },
    { id: 'n2', type: 'terminal', terminalTabId: 't2', x: 0, y: 0, width: 300, height: 200 },
    { id: 'n3', type: 'terminal', terminalTabId: 't3', x: 0, y: 0, width: 300, height: 200 },
  ] as CanvasNode[];
  const { buckets, flatTabIds } = orderedMapTerminalBuckets(nodes, tabs, groups, ['n2', 'n1', 'n3'], ['g1', 'g2']);
  expect(flatTabIds).toEqual(['t2', 't1', 't3']);
  expect(adjacentTerminalInList(flatTabIds, 't2', 1)).toBe('t1');
  expect(adjacentTerminalInList(flatTabIds, 't2', -1)).toBe('t3');
  expect(adjacentTerminalInList(flatTabIds, 't3', 1)).toBe('t2');
  expect(buckets.map((b) => b.key)).toEqual(['g1', 'g2']);
});

test('group shortcuts jump to last active terminal or cycle within the group', () => {
  const tabs = [
    { id: 't1', title: 'One', groupId: 'g1', lastUsedAt: 10, activePaneId: 'p1', terminals: [] },
    { id: 't2', title: 'Two', groupId: 'g1', lastUsedAt: 30, activePaneId: 'p2', terminals: [] },
    { id: 't3', title: 'Three', groupId: 'g2', lastUsedAt: 20, activePaneId: 'p3', terminals: [] },
  ] as unknown as Tab[];
  const groups = [
    { id: 'g1', name: 'One', color: '#fff', lastActiveTabId: 't2' },
    { id: 'g2', name: 'Two', color: '#fff', lastActiveTabId: 't3' },
  ] as Group[];
  const nodes = [
    { id: 'n1', type: 'terminal', terminalTabId: 't1', x: 0, y: 0, width: 300, height: 200 },
    { id: 'n2', type: 'terminal', terminalTabId: 't2', x: 0, y: 0, width: 300, height: 200 },
    { id: 'n3', type: 'terminal', terminalTabId: 't3', x: 0, y: 0, width: 300, height: 200 },
  ] as CanvasNode[];
  const { buckets } = orderedMapTerminalBuckets(nodes, tabs, groups, ['n1', 'n2', 'n3'], ['g1', 'g2']);
  expect(groupJumpTarget(buckets, 0, 't3', groups)).toBe('t2');
  expect(groupJumpTarget(buckets, 0, 't2', groups)).toBe('t1');
  expect(groupJumpTarget(buckets, 0, 't1', groups)).toBe('t2');
  expect(groupJumpTarget(buckets, 5, 't1', groups)).toBeNull();
});

test('sortedGroupNodeOrder sorts only the target group by recent or name', () => {
  const tabs = [
    { id: 't1', title: 'Zed', groupId: 'g1', lastUsedAt: 100, activePaneId: 'p1', terminals: [] },
    { id: 't2', title: 'Alpha', groupId: 'g1', lastUsedAt: 50, activePaneId: 'p2', terminals: [] },
    { id: 't3', title: 'Other', groupId: 'g2', lastUsedAt: 10, activePaneId: 'p3', terminals: [] },
  ] as unknown as Tab[];
  const nodes = [
    { id: 'n1', type: 'terminal', terminalTabId: 't1', x: 0, y: 0, width: 300, height: 200 },
    { id: 'n2', type: 'terminal', terminalTabId: 't2', x: 0, y: 0, width: 300, height: 200 },
    { id: 'n3', type: 'terminal', terminalTabId: 't3', x: 0, y: 0, width: 300, height: 200 },
  ] as CanvasNode[];
  expect(sortedGroupNodeOrder(nodes, tabs, ['n1', 'n2', 'n3'], 'g1', 'name')).toEqual(['n2', 'n1', 'n3']);
  expect(sortedGroupNodeOrder(nodes, tabs, ['n2', 'n1', 'n3'], 'g1', 'recent')).toEqual(['n1', 'n2', 'n3']);
});

test('reserved navigation shortcuts cover arrows, group digits, sort, and shift-reorder', () => {
  expect(isTerminalNavigationShortcut({ ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, key: 'ArrowUp' })).toBe(true);
  expect(isTerminalNavigationShortcut({ ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, key: 'ArrowDown' })).toBe(true);
  expect(isTerminalNavigationShortcut({ ctrlKey: true, altKey: true, metaKey: false, shiftKey: true, key: 'ArrowUp' })).toBe(true);
  expect(isTerminalNavigationShortcut({ ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, key: 's', code: 'KeyS' })).toBe(true);
  expect(isTerminalNavigationShortcut({ ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, key: '1', code: 'Digit1' })).toBe(true);
  expect(digitShortcutIndex({ key: '!', code: 'Digit3' })).toBe(2);
  expect(isTerminalNavigationShortcut({ ctrlKey: true, altKey: false, metaKey: false, shiftKey: false, key: 'ArrowUp' })).toBe(false);
});
