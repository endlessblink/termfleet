// Self-contained synthetic records. Never imports existing user state.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {seedBotRecordDirectory} from '../../termcontrol/bridge/trial-bots.mjs';
import {privateBridgeEnvironment} from './private-bridge-environment.mjs';

export function seedPrivateMoveFixture(root,botId) {
  if(!['92e6640f5c55','6986898abbcb'].includes(botId))throw Error('Private move recipe supports only its two synthetic fixture identities.');
  const config=path.join(root,'config'),trial=path.join(root,'trial'),req=path.join(root,'req'),bin=path.join(root,'bin'),home=path.join(root,'home'),cwd=path.join(root,'workspace');
  for(const directory of [config,path.join(config,'bots',botId),req,bin,home,cwd,path.join(root,'runtime'),path.join(root,'data')])fs.mkdirSync(directory,{recursive:true,mode:0o700});
  const bot={id:botId,generationId:randomUUID(),name:botId==='92e6640f5c55'?'health-coach_dev':'private-extra_dev',job:'Synthetic private move fixture',rules:'',provider:'claude',active:'claude',fallback:null,cwd,createdAt:Date.now(),sessions:{claude:{id:randomUUID(),started:false},codex:null},watches:[]};
  const directory=path.join(config,'bots',botId);
  fs.writeFileSync(path.join(directory,'bot.json'),JSON.stringify(bot));
  fs.writeFileSync(path.join(directory,'helpers.json'),'[]');
  fs.writeFileSync(path.join(directory,'chat.jsonl'),JSON.stringify({id:randomUUID(),at:Date.now(),role:'bot',text:'Synthetic conversation settled for the private move fixture.'})+'\n');
  fs.writeFileSync(path.join(config,'bots','provider-state.json'),JSON.stringify({version:1,bots:{}}));
  fs.writeFileSync(path.join(config,'owner-words.jsonl'),'');
  fs.writeFileSync(path.join(req,'ledger.jsonl'),'');
  const seeded=seedBotRecordDirectory({root,botId,bot});
  // The coach has a historical directory name; rename only our newly created seed.
  if(botId==='92e6640f5c55')fs.renameSync(seeded,trial);else fs.mkdirSync(trial);
  const provider=`#!/usr/bin/env node
(async()=>{let input='';for await(const part of process.stdin)input+=part;const p=JSON.parse(input);
const event=(kind,body={})=>console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:JSON.stringify({protocol:'tc-run/1',...p.identity,kind,...body})}]}}));
event('received');event('result',{decision:{reply:'Fake answer from the private check.'}});})();`;
  for(const name of ['claude','codex'])fs.writeFileSync(path.join(bin,name),provider,{mode:0o700});
  return {config,trial,req,bin,home,cwd};
}

export function privateMoveEnvironment(root,fixture,botId,port) {
  const {config,trial,req,bin,home}=fixture;
  return {...privateBridgeEnvironment(root,{port,config,trial,req,bin,home}),TC_NEW_BASE_BOTS:botId==='92e6640f5c55'?'':botId,
    TC_CLAUDE_BIN:path.join(bin,'claude'),TC_CODEX_BIN:path.join(bin,'codex')};
}
