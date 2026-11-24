import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

// The release-shaped fixture carries tracked source only, never ignored assets,
// real records or configuration. The caller owns this disposable destination.
export function copyTrackedSource(repo, destination) {
  repo=fs.realpathSync(repo);
  if(fs.existsSync(destination))throw Error('Private source destination must be new.');
  const files=execFileSync('git',['-C',repo,'ls-files','-z','--','scripts','shared','termcontrol','package.json','package-lock.json'],{encoding:'utf8'}).split('\0').filter(Boolean);
  for(const name of files) {
    const source=path.join(repo,name);
    if(path.isAbsolute(name)||name.split('/').some(part=>part==='..'||!part)||!fs.lstatSync(source).isFile()||fs.realpathSync(source)!==source)throw Error('Private source requires ordinary tracked files: '+name);
  }
  fs.mkdirSync(destination,{recursive:true,mode:0o700});
  for(const name of files) {
    const target=path.join(destination,name);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.copyFileSync(path.join(repo,name),target);
  }
  fs.symlinkSync(path.join(repo,'node_modules'),path.join(destination,'node_modules'));
  return destination;
}
