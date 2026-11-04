import { projectHelperCompletions } from './helper-completions.mjs';

// Publishing recorded evidence is separate from observing source receipts and
// from permission to execute a follow-up. Neither queue nor wake is exposed.
export function createHelperCompletionPublisher({ automatic, bots }) {
  let running=false;
  return async () => {
    if(running || automatic.draining)return;
    running=true;
    try {
      return await automatic.observe(()=>{
        const publication={read:bots.read.bind(bots),strictTaskChat:bots.strictTaskChat.bind(bots),
          append:(id,row)=>automatic.draining ? null : bots.append(id,row)};
        let failed=false;
        for(const bot of bots.list()) {
          if(automatic.draining)return;
          if(!projectHelperCompletions(publication,bot.id))failed=true;
        }
        if(failed)throw Error('Helper completion publication unavailable; durable receipts remain retryable.');
      },{label:'passive helper publication'});
    } finally {running=false;}
  };
}
