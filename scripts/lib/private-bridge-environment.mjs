// A bridge trial starts with an empty environment, then receives only private paths.
// Never spread process.env here: provider, request, daemon and Node overrides can
// otherwise escape a temporary config directory before the bridge even listens.
import fs from 'node:fs';
import path from 'node:path';

export function privateBridgeEnvironment(root,{port,bin=path.join(root,'bin'),home=path.join(root,'home'),config=path.join(root,'config'),trial=path.join(root,'trial'),req=path.join(root,'req')}={}) {
  const data=path.join(root,'data'),runtime=path.join(root,'runtime'),upload=path.join(root,'uploads');
  for(const directory of [root,bin,home,config,trial,req,data,runtime,upload,path.join(home,'.config'),path.join(home,'.cache')])fs.mkdirSync(directory,{recursive:true,mode:0o700});
  return {PATH:`${bin}:/usr/local/bin:/usr/bin:/bin`,LANG:'C.UTF-8',HOME:home,
    XDG_DATA_HOME:data,XDG_CONFIG_HOME:path.join(home,'.config'),XDG_CACHE_HOME:path.join(home,'.cache'),XDG_RUNTIME_DIR:runtime,TMPDIR:root,
    TC_PORT:String(port),TC_HOST:'127.0.0.1',TC_CONFIG_DIR:config,TC_TRIAL_DIR:trial,TC_UPLOAD_DIR:upload,
    TERMFLEET_REQ_DIR:req,TC_BOTS_HOME:home,TC_CODEX_HOME:home,TC_NO_AGENT_STATUS:'1',TERMFLEET_DAEMON_SOCKET:path.join(root,'absent-host-daemon.sock'),
    TC_CLAUDE_PROJECTS_DIR:path.join(home,'.claude/projects'),TC_CLAUDE_BIN:'/bin/false',TC_CODEX_BIN:'/bin/false',
    TC_PROVIDER_STATE_FILE:path.join(config,'bots/provider-state.json'),TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_WAITING_NOTIFY:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_CANARY:'1',TC_NO_DOCK_ICON:'1',TC_TRIAL_AUTOSTART:'0',TC_NEW_BASE_MOVE:'0'};
}
