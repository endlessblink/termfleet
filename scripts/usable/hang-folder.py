#!/usr/bin/env python3
"""A folder that stops answering, for `npm run usable` journey C21. Never used on a real drive.

Mounts an empty filesystem over <dir> whose server never answers. Every look at <dir> or anything under it
then waits, exactly like a hung drive (the waiting process sits in `request_wait_answer`). On SIGTERM the
server goes away: waiting calls fail at once and the mount is removed.

Only works inside the run's own user + mount namespace (scripts/usable/run.mjs re-runs itself in one),
so the hanging mount is invisible to every other process on the machine.

Usage: hang-folder.py <dir>     (prints "hanging <dir>" once the folder hangs)
"""
import ctypes
import os
import signal
import sys
import time

target = os.path.abspath(sys.argv[1])
if os.environ.get("USABLE_SANDBOX") != "1":
    sys.exit("refusing: only inside the usable run's private sandbox")
if not target.startswith(os.environ.get("USABLE_WORLD", "/nonexistent") + "/"):
    sys.exit("refusing: the folder must be inside the run's own private world")

libc = ctypes.CDLL("libc.so.6", use_errno=True)
fd = os.open("/dev/fuse", os.O_RDWR)
opts = f"fd={fd},rootmode=40000,user_id={os.getuid()},group_id={os.getgid()}".encode()
MS_NOSUID, MS_NODEV = 2, 4
if libc.mount(b"usable-hang", target.encode(), b"fuse", MS_NOSUID | MS_NODEV, opts) != 0:
    err = ctypes.get_errno()
    sys.exit(f"could not mount the hanging folder: {os.strerror(err)}")
print(f"hanging {target}", flush=True)


def release(*_):
    os.close(fd)  # no server: every waiting call fails with "not connected" at once
    libc.umount2(target.encode(), 2)  # MNT_DETACH
    sys.exit(0)


signal.signal(signal.SIGTERM, release)
signal.signal(signal.SIGINT, release)
while True:
    time.sleep(3600)  # never read /dev/fuse: nothing is ever answered
