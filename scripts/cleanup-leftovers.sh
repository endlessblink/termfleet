#!/bin/bash
# Runs after the TermControl bridge has EXITED (systemd ExecStopPost). By then the bridge has waited for running bot replies, so anything still in
# its service group is a leftover (bot browsers and their helpers) that would otherwise block the next start ("Failed with result 'resources'",
# chat down on 2 Nov 10:20, 16:03 and 19:04). Nothing here can touch terminals: they live in the separate PTY daemon service.
if [ -n "$CLEANUP_PROCS_FILE" ]; then procs="$CLEANUP_PROCS_FILE"; else
  cg=$(systemctl --user show termcontrol.service -p ControlGroup --value 2>/dev/null)
  [ -n "$cg" ] || exit 0
  procs="/sys/fs/cgroup${cg}/cgroup.procs"
fi
[ -r "$procs" ] || exit 0
pids=$(grep -vx "$$" "$procs" | grep -vx "$PPID")
[ -n "$pids" ] || exit 0
echo "[leftovers] stopping $(echo "$pids" | wc -l) leftover process(es) of the old bridge: $(echo $pids)"
[ -n "$CLEANUP_DRYRUN" ] || kill -KILL $pids 2>/dev/null
exit 0
