#!/usr/bin/env node
// --inspect lists candidates/recipes without reading production.
// <id> --revision <full-sha> --pane <id> --pane <id> [--item-sha <sha>] [--check]
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {archiveItem,carriedItemSha,verifyArchiveItem,archiveRecipes} from './lib/proven-items.mjs';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const file=path.join(repo,'docs/plan-review/carried.json'),args=process.argv.slice(2),id=args.shift();
const flags={},paneIds=[];
try{
  if(!id || id.startsWith('--'))throw Error('Name one carried item; use --inspect to see exact candidates and the supported recipe.');
  while(args.length){
    const flag=args.shift();
    if(['--inspect','--check'].includes(flag)){if(flags[flag])throw Error(`Duplicate ${flag}`);flags[flag]=true;continue;}
    if(!['--revision','--pane','--item-sha'].includes(flag))throw Error('Use fresh machine evidence; arbitrary --proof links are not archival authority.');
    const value=args.shift();if(!value || value.startsWith('--'))throw Error(`Missing value for ${flag}`);
    if(flag==='--pane')paneIds.push(value);else{if(flags[flag])throw Error(`Duplicate ${flag}`);flags[flag]=value;}
  }
  const bytes=fs.readFileSync(file,'utf8'),carried=JSON.parse(bytes);
  if(flags['--inspect']){
    console.log(JSON.stringify({state:'in_progress',candidates:carried.filter(item=>item.id===id&&!item.archived).map(item=>({id:item.id,title:item.title,itemSha:carriedItemSha(item)})),recipes:archiveRecipes.filter(recipe=>recipe.id===id)},null,2));
  }else{
    const decision=await verifyArchiveItem({carried,id,itemSha:flags['--item-sha'],repo,revision:flags['--revision'],paneIds});
    if(!decision.allow){console.error(JSON.stringify(decision));process.exitCode=2;}
    else if(flags['--check'])console.log(JSON.stringify({state:'verified',archived:false}));
    else{
      const lock=`${file}.archive-lock`,fd=fs.openSync(lock,'wx',0o600);
      try{
        if(fs.readFileSync(file,'utf8')!==bytes)throw Error('Carried items changed during verification; no archive written.');
        archiveItem(carried,id,decision.admission,{itemSha:flags['--item-sha']});
        const next=JSON.stringify(carried,null,2)+'\n',temporary=`${file}.archive-${process.pid}`;
        const out=fs.openSync(temporary,'wx',0o600);
        try{fs.writeFileSync(out,next);fs.fsyncSync(out);}finally{fs.closeSync(out);}
        fs.renameSync(temporary,file);
        const directory=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(directory);}finally{fs.closeSync(directory);}
      }finally{fs.closeSync(fd);fs.unlinkSync(lock);}
      execFileSync(process.execPath,[path.join(repo,'scripts/plan-door.mjs'),'render'],{stdio:'inherit'});
      console.log(`${id} archived after fresh per-item machine verification.`);
    }
  }
}catch(error){console.error(error.message);process.exitCode=2;}
