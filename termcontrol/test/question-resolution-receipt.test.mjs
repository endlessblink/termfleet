import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {chromium} from 'playwright';

const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const start = html.indexOf('function botQuestionHtml(');
const end = html.indexOf('\n// A bot that ends its reply', start);
const render = vm.runInNewContext(`(${html.slice(start, end)})`, {
  interactiveQuestion: () => null, botQuestionResolution: m => m.questionResolution,
  ui: en => en, cui: en => en, esc: s => String(s), mediaKindOf: () => null, cardReplyButton: () => '',
});

for (const source of ['owner', 'authenticated-control', 'internal', 'unknown']) {
  for (const state of ['answered', 'dismissed']) test(`${source} ${state} has a neutral explicit resolution receipt`, () => {
    const output = render({id:'q',question:{text:'Independent approval?',options:['Yes','No']},questionResolution:{source,state,text:''}}, []);
    assert.match(output, state === 'dismissed' ? /Dismissed\./ : /Marked already answered\./);
    if (state === 'dismissed') assert.match(output,/No answer recorded\./);
    assert.doesNotMatch(output, /Noam|owner|Your answer:/);
    assert.equal((output.match(/disabled/g) || []).length, 2);
  });
}
test('genuine answer and pending approval do not acquire an explicit management receipt', () => {
  for (const resolution of [undefined,{source:'answerTo',state:'answered',text:'Yes'}]) {
    const output=render({id:'q',question:{text:'Independent approval?',options:['Yes','No']},questionResolution:resolution},[]);
    assert.doesNotMatch(output,/Dismissed\.|Marked already answered\./);
    if (!resolution) assert.doesNotMatch(output,/data-answer="[^"]*"[^>]* disabled/);
  }
});

test('dismissed choices look inactive on a phone while genuine pending choices stay enabled',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const question={text:'Which meals should the weekly plan cover?',options:['All meals','Dinner only'],recommended:0};
  const styles=[...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n');
  await page.setContent(`<style>${styles}</style>${render({id:'dismissed',question,questionResolution:{source:'authenticated-control',state:'dismissed',text:''}},[])}${render({id:'pending',question},[])}`);
  const dismissed=page.locator('[data-qid="dismissed"] [data-answer]').first(),pending=page.locator('[data-qid="pending"] [data-answer]').first();
  assert.equal(await dismissed.isDisabled(),true);assert.equal(await pending.isEnabled(),true);
  const dim=await dismissed.evaluate(e=>({opacity:Number(getComputedStyle(e).opacity),cursor:getComputedStyle(e).cursor}));
  assert.ok(dim.opacity<1);assert.equal(dim.cursor,'default');
 }finally{await browser.close();}
});
