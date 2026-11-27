#!/usr/bin/env node
import net from "node:net";

const id = process.argv[2];
if (!id) {
  console.error("usage: termfleet-stop-session.mjs <id>");
  process.exit(2);
}
const runtimeDir = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`;
const socket = net.createConnection(`${runtimeDir}/terminal-workspace/daemon.sock`);
let response = "";
socket.setEncoding("utf8");
socket.on("data", (chunk) => { response += chunk; });
socket.once("error", (error) => { console.error(error.message); process.exit(1); });
// TF-230: name the closer (argv[3], else the calling terminal) so the map card says who ended it.
const by = process.argv[3] || (process.env.TERMFLEET_PANE_ID ? `agent:${process.env.TERMFLEET_PANE_ID}` : "stop-session");
socket.once("connect", () => socket.end(JSON.stringify({ type: "killSession", id, user_requested: false, by })));
socket.once("end", () => process.stdout.write(response));
