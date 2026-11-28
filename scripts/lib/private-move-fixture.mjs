// Self-contained synthetic records. Never imports existing user state.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {privateBridgeEnvironment} from './private-bridge-environment.mjs';

// The two fixture identities cover both providers; the coach runs Codex, the extra bot Claude.
export const PRIVATE_MOVE_PROVIDERS={'92e6640f5c55':'codex','6986898abbcb':'claude'};
export const PLAIN_BOT='bbbbbbbbbbbb';

export function seedPrivateMoveFixture(root,botId) {
  const provider=PRIVATE_MOVE_PROVIDERS[botId];
  if(!provider)throw Error('Private move recipe supports only its two synthetic fixture identities.');
  const config=path.join(root,'config'),req=path.join(root,'req'),cwd=path.join(root,'workspace'),sessions={};
  fs.mkdirSync(cwd,{recursive:true,mode:0o700});fs.mkdirSync(req,{recursive:true,mode:0o700});
  for(const [id,name] of [[botId,botId==='92e6640f5c55'?'health-coach_dev':'private-extra_dev'],[PLAIN_BOT,'private-plain_dev']]){
    const directory=path.join(config,'bots',id);fs.mkdirSync(directory,{recursive:true,mode:0o700});
    const bot={id,generationId:randomUUID(),name,job:'Synthetic private move fixture',rules:'',provider,active:provider,fallback:null,cwd,createdAt:Date.now(),sessions:{claude:{id:randomUUID(),started:false},codex:null},watches:[]};
    sessions[id]={provider,active:provider,fallback:null,model:null,sessions:bot.sessions};
    fs.writeFileSync(path.join(directory,'bot.json'),JSON.stringify(bot));
    fs.writeFileSync(path.join(directory,'helpers.json'),'[]');
    fs.writeFileSync(path.join(directory,'chat.jsonl'),[
      {id:randomUUID(),at:Date.now()-60000,role:'operator',text:'Synthetic question before the move.'},
      {id:randomUUID(),at:Date.now()-50000,role:'bot',text:'Synthetic conversation settled for the private move fixture.'}].map(row=>JSON.stringify(row)).join('\n')+'\n');
  }
  fs.writeFileSync(path.join(config,'bots','provider-state.json'),JSON.stringify({version:1,bots:sessions}));
  fs.writeFileSync(path.join(config,'owner-words.jsonl'),'');
  fs.writeFileSync(path.join(req,'ledger.jsonl'),'');
  return {config,req,cwd,home:path.join(root,'home'),bin:path.join(root,'bin')};
}

export function privateMoveEnvironment(root,port) {
  const bin=path.join(root,'bin');
  return {...privateBridgeEnvironment(root,{port}),TC_CLAUDE_BIN:path.join(bin,'claude'),TC_CODEX_BIN:path.join(bin,'codex'),TERMFLEET_GENTLE_BRAINS:'0'};
}
