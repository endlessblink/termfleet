import test from 'node:test';
import assert from 'node:assert/strict';
import { terminalMessageHits, terminalSearchQuery, TERMINAL_SEARCH_MAX_EVENTS, TERMINAL_SEARCH_MAX_RESULTS } from '../bridge/terminal-search.mjs';

const find = (events,q='עברית') => terminalMessageHits({paneId:'exact-pane',events,query:terminalSearchQuery(q)});
test('searches Hebrew and mixed case in visible user and assistant messages; exact pane identity only',()=>{
 const hits=find([{kind:'user',text:'שאלה בעברית, Resolve?'},{kind:'assistant',at:'2026-12-04T08:00:00Z',text:'תשובה בעברית: RESOLVE',path:'/synthetic/hidden',internal:'never return this'}],'resolve');
 assert.deepEqual(hits,[
 {kind:'terminal',paneId:'exact-pane',role:'assistant',at:'2026-12-04T08:00:00Z',snippet:'תשובה בעברית: RESOLVE'},
 {kind:'terminal',paneId:'exact-pane',role:'user',at:null,snippet:'שאלה בעברית, Resolve?'}]);
});
test('does not return tool, notice, system or unknown records',()=>{
 assert.deepEqual(find(['tool','notice','system','shell','unknown'].map(kind=>({kind,text:'עברית'}))),[]);
});
test('limits scanned messages, long message text and total hits',()=>{
 const target={kind:'user',text:'עברית'};
 assert.deepEqual(find([target,...Array(TERMINAL_SEARCH_MAX_EVENTS).fill({kind:'assistant',text:'לא קשור'})]),[]);
 assert.deepEqual(find([{kind:'assistant',text:'a'.repeat(8192)+'עברית'}]),[]);
 assert.equal(find(Array(TERMINAL_SEARCH_MAX_EVENTS).fill(target)).length,TERMINAL_SEARCH_MAX_RESULTS);
});
test('blank query, normalized Unicode and excerpt centered near the result',()=>{
 assert.deepEqual(find([{kind:'user',text:'עברית'}],'  '),[]);
 const out=find([{kind:'assistant',text:'x'.repeat(300)+' קפה Cafe\u0301 '+'מ'.repeat(500)}],'CAFÉ');
 assert.equal(out.length,1);
 assert.ok(out[0].snippet.includes('Café'));
 assert.ok(out[0].snippet.length<=242);
});
