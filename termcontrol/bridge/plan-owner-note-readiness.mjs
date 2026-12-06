import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const signal='termfleet-owner-note:available:v1\n';

// Visibility only. No requests, cookies, plan data, or writes are conveyed.
export function createOwnerNoteReadiness({socketPath, available}) {
  const folder=path.dirname(socketPath);
  let server, retiring=false;
  return {
    start(){
      if(server||retiring)return;
      try{
        fs.mkdirSync(folder,{recursive:true,mode:0o700});
        const s=fs.lstatSync(folder);
        if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077)!==0||fs.realpathSync(folder)!==folder)return;
      }catch{return;}
      server=net.createServer(client=>{
        client.on('error',()=>{});
        try{client.end(!retiring&&available()===true?signal:undefined);}
        catch{client.end();}
      });
      server.on('error',()=>{}); // disabled rather than unlinking an unknown existing path
      server.listen(socketPath,()=>{
        try{
          const s=fs.lstatSync(socketPath);
          if(!s.isSocket()||s.uid!==process.getuid())throw Error('Invalid readiness socket');
          fs.chmodSync(socketPath,0o600);
        }catch{retiring=true;server.close();}
      });
      server.unref();
    },
    stop(){retiring=true;if(server?.listening)server.close();}
  };
}
