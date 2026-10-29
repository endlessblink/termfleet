// Optional maintenance bootstrap. The existing server entrypoint is unchanged.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function startupMode(value) {
  if (value === undefined) return 'normal';
  if (value === '1') return 'maintenance';
  throw new Error('TC_STARTUP_MAINTENANCE must be absent or exactly 1.');
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (startupMode(process.env.TC_STARTUP_MAINTENANCE) === 'maintenance') {
    const { startMaintenanceServer } = await import('./startup-maintenance.mjs');
    startMaintenanceServer();
  } else {
    await import('./server.mjs');
  }
}
