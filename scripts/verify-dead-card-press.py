#!/usr/bin/env python3
"""TF-230 stand-in check: a press on a dead map card brings its own saved conversation back in that same pane.

Runs a private terminal service (temp XDG dirs, fake `codex` on PATH; never his service, cards or conversations) and
sends exactly the calls the map card makes:

  installed app's order: attach first (ensureSession), then nothing restores -> the pane comes back as a plain shell.
  new app's order:       name the conversation (updateRecovery), lift the close (restoreSession reviewed), record the
                         press (recordPress), then attach (ensureSession) -> `codex resume <id>` runs in the same pane,
                         the saved text is replayed, and the press is in the service's own event log.

Usage: verify-dead-card-press.py <terminal service binary>   (exit 0 = the new order works on that binary)
"""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importlib.util

spec = importlib.util.spec_from_file_location("rr", Path(__file__).resolve().parent / "verify-restart-restore.py")
rr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rr)

CONVERSATION = "019d2a77-aaaa-4bbb-8ccc-dddddddddddd"


def seed_dead_card(env, pane, workspace):
    rr.seed_checkpoint(env, pane, "earlier codex conversation text\n", {
        "cwd": workspace, "command": "/bin/sh", "cols": 100, "rows": 30,
    })
    # Closed by its agent (the state most of his dead cards are in).
    with open(os.path.join(rr.sessions_dir(env), f"{rr.encode_id(pane)}.lifecycle.json"), "w") as f:
        json.dump("intentional-kill", f)


def run(binary, order):
    rr.BIN = Path(binary)
    tmp, env, sock, log_dir = rr.setup_env()
    fake_bin = os.path.join(tmp, "bin")
    rr.write_fake_codex(fake_bin)
    workspace = os.path.join(tmp, "card-folder")
    os.makedirs(workspace)
    # A throwaway HOME with no profile and a short PATH: the service starts the conversation through a login shell, which
    # with his real HOME would put the real `codex` back in front. Canary: that shell must resolve `codex` to the stand-in.
    home = os.path.join(tmp, "home")
    os.makedirs(home)
    env = dict(env, HOME=home, PATH=f"{fake_bin}:/usr/bin:/bin", SHELL="/bin/sh", CODEX_HOME=os.path.join(home, ".codex"))
    which = subprocess.run(["bash", "-lc", "command -v codex"], env=env, capture_output=True, text=True).stdout.strip()
    if which != os.path.join(fake_bin, "codex"):
        shutil.rmtree(tmp, ignore_errors=True)
        return False, [f"canary failed: a login shell finds codex at {which!r}, not the stand-in; stopped before starting anything"]
    # The service reads the conversation's own record under HOME; give the stand-in one, as his nine cards have.
    rollouts = os.path.join(home, ".codex", "sessions", "2026", "11", "27")
    os.makedirs(rollouts)
    with open(os.path.join(rollouts, f"rollout-2026-11-27T10-00-00-{CONVERSATION}.jsonl"), "w") as f:
        f.write(json.dumps({"type": "session_meta", "payload": {"id": CONVERSATION, "cwd": workspace}}) + "\n")
    pane = "terminal-tab1-pane1"
    seed_dead_card(env, pane, workspace)
    log_path = os.path.join(log_dir, "service.log")
    d = rr.start_daemon(env, log_path)
    ok, notes = False, []
    try:
        if not rr.wait_up(sock):
            notes.append("service never came up")
            rr.print_log_tail(log_path)
            return False, notes
        if order == "new":
            upd = rr.send(sock, {"type": "updateRecovery", "id": pane, "update": {
                "cwd": workspace, "provider": "codex", "launchProfile": "terminal",
                "providerSessionId": CONVERSATION, "restoreStatus": "pending"}})
            notes.append(f"name the conversation -> {upd}")
            res = rr.send(sock, {"type": "restoreSession", "id": pane, "reviewed": True})
            notes.append(f"lift the close -> {res}")
            press = rr.send(sock, {"type": "recordPress", "id": pane, "action": "connect", "result": "stand-in press"})
            notes.append(f"record the press -> {press}")
        ens = rr.send(sock, {"type": "ensureSession", "id": pane})
        notes.append(f"attach -> {ens}")
        text = rr.snapshot_until(sock, pane, f"FAKE_CODEX_ARGS=resume {CONVERSATION}", tries=40)
        resumed = f"FAKE_CODEX_ARGS=resume {CONVERSATION}" in text
        same_pane = f"FAKE_CODEX_PANE={pane}" in text
        replay = "earlier codex conversation text" in text
        events = rr.send(sock, {"type": "listSessionEvents"})
        flat = json.dumps(events)
        pressed = "card-press" in flat and "stand-in press" in flat
        notes.append(f"conversation resumed={resumed} same pane={same_pane} saved text replayed={replay} press recorded={pressed}")
        ok = resumed and same_pane and replay and pressed
        return ok, notes
    finally:
        if d:
            d.kill()
            d.wait()
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    binary = sys.argv[1]
    old_ok, old_notes = run(binary, "old")
    print("installed app's order (attach first):")
    for n in old_notes:
        print("  ", n)
    new_ok, new_notes = run(binary, "new")
    print("new app's order (restore, then attach):")
    for n in new_notes:
        print("  ", n)
    print("RESULT:", "PASS" if new_ok else "FAIL", "| attach-first order resumed:", old_ok)
    return 0 if new_ok and not old_ok else 1


if __name__ == "__main__":
    sys.exit(main())
