# TermFleet plain terminal (Noam 12 Dec 2026, plan Q.27): the shell itself reports each command.
# Started as `bash --rcfile <this file> -i` for a Terminal opened from the phone. It loads the
# usual startup files first, then writes the same per-terminal status file the agent hooks use:
#   working  + the command, when a command starts
#   idle     + done + its exit code, when it ends
# Nothing is printed into the terminal and nothing is sent anywhere.
[ -n "$__TF_SHELL" ] && return
__TF_SHELL=1
[ -r /etc/bash.bashrc ] && . /etc/bash.bashrc
[ -r "$HOME/.bashrc" ] && . "$HOME/.bashrc"

__tf_fnv() {
  local s=$1 h=2166136261 i c
  for ((i = 0; i < ${#s}; i++)); do
    printf -v c '%d' "'${s:i:1}"
    h=$(( ((h ^ c) * 16777619) & 0xFFFFFFFF ))
  done
  printf '%08x' "$h"
}

__tf_files=()
if [ -n "$TERMFLEET_PANE_ID" ]; then
  __tf_dir="${XDG_DATA_HOME:-$HOME/.local/share}/terminal-workspace/agent-status"
  mkdir -p "$__tf_dir" 2>/dev/null
  __tf_files+=("$__tf_dir/pane-$(__tf_fnv "$TERMFLEET_PANE_ID").json")
  # Same two names the agent status hook writes: the full runtime id and its terminal id.
  if [[ $TERMFLEET_PANE_ID =~ ^terminal-[0-9a-fA-F-]{36}-([0-9a-fA-F-]{36})$ ]]; then
    __tf_files+=("$__tf_dir/pane-$(__tf_fnv "${BASH_REMATCH[1]}").json")
  fi
fi

__tf_json() {
  local s=${1//\\/\\\\}
  s=${s//\"/\\\"}
  s=${s//[$'\n\t\r']/ }
  s=${s//[$'\001'-$'\037']/}
  printf '%s' "${s:0:400}"
}

__tf_now() { local t=${EPOCHREALTIME//[.,]/}; printf '%s' "$(( t / 1000 ))"; }

# __tf_write <turn> <reason> <command> [exit]
__tf_write() {
  [ ${#__tf_files[@]} -gt 0 ] || return 0
  local now body f
  now=$(__tf_now)
  body="{\"source\":\"termfleet-shell\",\"paneId\":\"$(__tf_json "$TERMFLEET_PANE_ID")\",\"cwd\":\"$(__tf_json "$PWD")\",\"turn\":\"$1\",\"turnReason\":\"$2\",\"command\":\"$(__tf_json "$3")\",\"lastExit\":${4:-null},\"startedAt\":${__tf_started:-null},\"updatedAt\":$now}"
  for f in "${__tf_files[@]}"; do
    printf '%s\n' "$body" > "$f.$$.tmp" 2>/dev/null && mv -f "$f.$$.tmp" "$f" 2>/dev/null
  done
  # Checks only: every record in order (termcontrol/test/shell-status.test.mjs).
  [ -n "$TERMFLEET_SHELL_TRACE" ] && printf '%s\n' "$body" >> "$TERMFLEET_SHELL_TRACE"
  return 0
}

__tf_armed=0
__tf_ran=0
__tf_command=''

__tf_preexec() {
  [ "$__tf_armed" = 1 ] || return 0
  [ -n "$COMP_LINE" ] && return 0
  __tf_armed=0
  # An empty line goes straight to the prompt hooks: nothing was run.
  [[ $BASH_COMMAND == __tf_precmd* ]] && return 0
  local line
  line=$(HISTTIMEFORMAT='' builtin history 1 2>/dev/null)
  line=${line#"${line%%[![:space:]]*}"}
  # The whole history number goes, not only its first digit (Q.51, 17 Dec 2026: "01  echo hello"), and the
  # '*' bash puts after the number of an edited entry with it.
  line=${line#"${line%%[!0-9]*}"}
  line=${line#\*}
  line=${line#"${line%%[![:space:]]*}"}
  [ -n "$line" ] || line=$BASH_COMMAND
  __tf_command=$line
  __tf_started=$(__tf_now)
  __tf_ran=1
  __tf_write working command "$__tf_command"
}

__tf_precmd() {
  local code=$?
  if [ "$__tf_ran" = 1 ]; then
    __tf_ran=0
    __tf_write idle done "$__tf_command" "$code"
  fi
}

__tf_arm() { __tf_armed=1; }

# Leaving the shell (exit, closed terminal) is not a command still running.
__tf_exit() { __tf_write idle exited ''; }
trap '__tf_exit' EXIT
trap '__tf_preexec' DEBUG
# Join our hooks around whatever the startup files set (15 Dec 2026, plan Q.52). A value that
# already ends in ';' (zoxide sets "__zoxide_hook;") must not become ';;', which is a syntax
# error on every prompt and silently stops all reporting. bash 5.1+ also allows an array.
if [[ $(declare -p PROMPT_COMMAND 2>/dev/null) == 'declare -a'* ]] && (( ${#PROMPT_COMMAND[@]} > 1 )); then
  PROMPT_COMMAND=(__tf_precmd "${PROMPT_COMMAND[@]}" __tf_arm)
else
  __tf_pc=${PROMPT_COMMAND-}
  while :; do case $__tf_pc in [[:space:]\;]*) __tf_pc=${__tf_pc#?} ;; *) break ;; esac; done
  while :; do case $__tf_pc in *[[:space:]\;]) __tf_pc=${__tf_pc%?} ;; *) break ;; esac; done
  PROMPT_COMMAND="__tf_precmd${__tf_pc:+;$__tf_pc};__tf_arm"
  unset __tf_pc
fi

__tf_write idle ready ''
if [ -n "$TERMFLEET_SHELL_FIRST" ]; then
  __tf_first=$TERMFLEET_SHELL_FIRST
  unset TERMFLEET_SHELL_FIRST
  builtin history -s -- "$__tf_first"
  printf '%s\n' "\$ $__tf_first"
  __tf_command=$__tf_first
  __tf_started=$(__tf_now)
  __tf_write working command "$__tf_first"
  eval -- "$__tf_first"
  __tf_write idle done "$__tf_first" "$?"
  unset __tf_first
fi
