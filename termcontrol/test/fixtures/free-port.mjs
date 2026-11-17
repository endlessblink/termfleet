// The bridge is started on the port named in TC_PORT and cannot report a port it chose itself, so a test
// that starts one asks the system for a port that is free right now instead of guessing a random number
// in a small shared range (two test files guessing the same number was a come-and-go failure).
import net from 'node:net';

export async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}
