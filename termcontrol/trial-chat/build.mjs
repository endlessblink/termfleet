import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
export async function buildChat(outDir = fileURLToPath(new URL('./dist', import.meta.url))) {
  return build({ configFile: false, root: fileURLToPath(new URL('.', import.meta.url)),
    base: '/app/trial/', build: { outDir, emptyOutDir: true }, logLevel: 'warn' });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildChat();
