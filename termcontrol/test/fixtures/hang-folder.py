#!/usr/bin/env python3
"""Test fixture: a folder that stops answering, like a hung drive (S2.164 / TF-265, 7 Dec 2026).

Mounts an empty FUSE filesystem over <dir> whose server never reads a request, so every look at <dir> or
anything under it waits (the caller sits in `request_wait_answer`, exactly as the live bridge did on the hung
D drive). On SIGTERM the server goes away: waiting calls fail at once ("not connected") and the mount is removed.

Only runs inside a private user + mount namespace made by the test (TF_HANG_SANDBOX=1), and only on a folder
inside the test's own temporary root (TF_HANG_ROOT), so the hanging mount is invisible to every other process.

Usage: hang-folder.py <dir>     (prints "hanging <dir>" once the folder hangs)
"""
import ctypes
import os
import signal
import sys
import time

target = os.path.abspath(sys.argv[1])
if os.environ.get("TF_HANG_SANDBOX") != "1":
    sys.exit("refusing: only inside the test's private sandbox")
if not target.startswith(os.environ.get("TF_HANG_ROOT", "/nonexistent") + "/"):
    sys.exit("refusing: the folder must be inside the test's own temporary root")

libc = ctypes.CDLL("libc.so.6", use_errno=True)
fd = os.open("/dev/fuse", os.O_RDWR)
opts = f"fd={fd},rootmode=40000,user_id={os.getuid()},group_id={os.getgid()}".encode()
MS_NOSUID, MS_NODEV = 2, 4
if libc.mount(b"tf-hang", target.encode(), b"fuse", MS_NOSUID | MS_NODEV, opts) != 0:
    sys.exit(f"could not mount the hanging folder: {os.strerror(ctypes.get_errno())}")
print(f"hanging {target}", flush=True)


def release(*_):
    os.close(fd)
    libc.umount2(target.encode(), 2)  # MNT_DETACH
    sys.exit(0)


_ = signal.signal(signal.SIGTERM, release)
_ = signal.signal(signal.SIGINT, release)
while True:
    time.sleep(3600)
