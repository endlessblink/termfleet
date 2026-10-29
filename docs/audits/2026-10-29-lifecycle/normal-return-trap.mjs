import fs from 'node:fs';
import cp from 'node:child_process';
import net from 'node:net';
import {syncBuiltinESMExports} from 'node:module';
const log=(kind)=>fs.appendFileSync(process.env.TRAP_LOG,JSON.stringify({kind,at:Date.now()})+'\n');
for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])cp[name]=()=>{log('process:'+name);throw Error('Offline fixture refuses subprocess');};
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
 const raw=Array.isArray(args[0])?args[0][0]:args[0];const p=typeof raw==='string'?raw:raw?.path;
 if(p===process.env.TERMFLEET_DAEMON_SOCKET)return connect.apply(this,args);
 log('outbound-network');throw Error('Offline fixture refuses external sockets');
};
globalThis.fetch=async()=>{log('fetch');throw Error('Offline fixture refuses outbound HTTP');};
syncBuiltinESMExports();
