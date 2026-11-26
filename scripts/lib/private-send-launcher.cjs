// Test plumbing for the private send check: the stand-in Codex launcher. Like the real `codex` command (a node script), it holds no
// conversation itself; it starts the native program, named codex, which does (scripts/lib/private-send-helper.cjs), and passes the
// terminal, its arguments and its exit straight through.
const { spawn } = require('node:child_process'), path = require('node:path');
const nativeDir = path.join(path.dirname(path.dirname(process.argv[1])), 'helpernative');
const child = spawn(path.join(nativeDir, 'codex'), [path.join(nativeDir, 'codex-native.cjs'), ...process.argv.slice(2)], { stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
