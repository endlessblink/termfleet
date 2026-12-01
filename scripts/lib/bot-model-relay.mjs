// Runs only inside the process boundary. It cannot reach an upstream network;
// it translates namespace-local HTTP to the separately metered Unix socket.
import http from 'node:http';
import { spawn } from 'node:child_process';

const socketPath = '/run/model-budget/gateway.sock';
const command = process.argv[2];
if (!command || process.env.TF_MODEL_GATEWAY_SOCKET !== socketPath) throw new Error('Model relay requires the isolated gateway socket');
const server = http.createServer((req, res) => {
  const forwarded = http.request({ socketPath, method: req.method, path: req.url, headers: req.headers, agent: false }, response => {
    res.writeHead(response.statusCode, response.headers);
    response.on('error', () => res.destroy());
    response.pipe(res);
  });
  forwarded.on('error', () => { if (res.destroyed || res.writableEnded) return; if (!res.headersSent) res.writeHead(502); res.end(); });
  req.on('error', () => forwarded.destroy()); req.on('aborted', () => forwarded.destroy());
  res.on('close', () => forwarded.destroy()); req.pipe(forwarded);
});
const reject = (_req, socket) => socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
server.on('upgrade', reject); server.on('connect', reject);
server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}`;
  const args = process.argv.slice(3).map(arg => arg.replaceAll('__TERMFLEET_MODEL_GATEWAY_URL__', url));
  const child = spawn(command, args, { env: { ...process.env, TF_MODEL_GATEWAY_URL: url }, stdio: 'inherit' });
  let finished = false;
  const finish = code => { if (finished) return; finished = true; server.closeAllConnections(); server.close(() => { process.exitCode = code; }); };
  child.on('error', () => finish(1));
  child.on('close', code => finish(code ?? 1));
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => child.kill(signal));
});
