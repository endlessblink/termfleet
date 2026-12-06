#!/usr/bin/env python3
"""Prints the private desktop app's on-screen controls and texts as JSON lines, read from the accessibility tree.
Run only inside the private virtual screen and private message bus of `npm run usable` (scripts/usable/desktop-session.mjs)."""
import json
import sys
import gi
gi.require_version("Atspi", "2.0")
from gi.repository import Atspi

ACTION_ROLES = {"push button", "toggle button", "menu item", "check box", "radio button", "link", "entry",
                "combo box", "page tab", "list item", "text", "check menu item", "radio menu item", "slider"}
rows = []


def walk(node, depth=0):
    if node is None or depth > 60:
        return
    try:
        role = node.get_role_name()
        name = (node.get_name() or "").replace("\n", " ")
        states = node.get_state_set()
        if states.contains(Atspi.StateType.SHOWING) and (role in ACTION_ROLES or name):
            try:
                ext = node.get_extents(Atspi.CoordType.SCREEN)
                box = [ext.x, ext.y, ext.width, ext.height]
            except Exception:
                box = [-1, -1, -1, -1]
            if box[2] > 0 and box[3] > 0:
                rows.append({"role": role, "name": name[:200], "box": box,
                             "disabled": not states.contains(Atspi.StateType.ENABLED)})
        for i in range(node.get_child_count()):
            walk(node.get_child_at_index(i), depth + 1)
    except Exception:
        return


desktop = Atspi.get_desktop(0)
for i in range(desktop.get_child_count()):
    walk(desktop.get_child_at_index(i))
for r in rows:
    sys.stdout.write(json.dumps(r, ensure_ascii=False) + "\n")
