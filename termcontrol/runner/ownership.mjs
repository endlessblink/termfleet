import { spawn } from 'node:child_process';
import { createServer, createConnection } from 'node:net';
import { chmodSync, rmSync } from 'node:fs';
import { once } from 'node:events';

// Kernel flock is released even after SIGKILL. No stale pid-file lease stealing.
export async function ownChat(directory, token, onStop) {
  const holder=spawn('flock',['-n','-E','73',`${directory}/runner.lock`,process.execPath,'-e','process.stdout.write("locked\\n");process.stdin.resume();'],{stdio:['pipe','pipe','pipe']});
  holder.stderr.resume();
  const acquired=await new Promise((resolve,reject)=>{holder.once('error',reject);holder.stdout.once('data',()=>resolve(true));holder.once('exit',code=>code===73?resolve(false):code!==0&&reject(Error('chat lock failed')));});
  if(!acquired)return null;
  const socket=`${directory}/runner-control.sock`;
  rmSync(socket,{force:true}); // Only the kernel-lock owner may remove a stale socket.
  const server=createServer(connection=>{
    connection.setTimeout(2000,()=>connection.destroy());
    let input='';connection.on('error',()=>{});
    connection.on('data',part=>{
      input+=part;if(input.length>512)return connection.destroy();
      if(!input.includes('\n'))return;
      if(input.trim()!==token)return connection.destroy();
      connection.removeAllListeners('data');
      onStop().then(()=>connection.end('stopped\n'),()=>connection.destroy());
    });
  });
  try {server.listen(socket);await once(server,'listening');chmodSync(socket,0o600);}
  catch(error){holder.stdin.end();throw error;}
  return async()=>{await new Promise(resolve=>server.close(resolve));rmSync(socket,{force:true});const exit=once(holder,'exit');holder.stdin.end();await exit;};
}

export function stopChat(directory,token) {
  return new Promise(resolve=>{
    const socket=createConnection(`${directory}/runner-control.sock`);
    socket.setTimeout(2000,()=>{socket.destroy();resolve(false);});
    socket.on('error',()=>resolve(false));
    socket.on('connect',()=>socket.end(`${token}\n`));
    socket.on('data',()=>resolve(true));
    socket.on('close',()=>resolve(false));
  });
}
