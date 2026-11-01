#!/usr/bin/env node
// node scripts/build-mockup.mjs <source.html> [out.html]
// Turns a design page into ONE self-contained file: local <link rel="stylesheet">, <img src> and css url(...) are inlined (pictures as data: URIs),
// so it renders the same from any path, browser or viewer. Noam saw the unstyled source twice (1 Nov); the design gate now refuses relative links.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve, extname } from 'node:path';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif' };
const external = (u) => /^(https?:|data:|#|\/\/|mailto:)/i.test(u);
const dataUri = (file) => `data:${MIME[extname(file).toLowerCase()] || 'application/octet-stream'};base64,${readFileSync(file).toString('base64')}`;

export function inlineLocal(html, baseDir) {
  const css = (text, dir) => text.replace(/@import\s+url\([^)]*\);?/g, '').replace(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g, (m, u) => {
    if (external(u)) return m; const f = resolve(dir, u); return existsSync(f) ? `url(${dataUri(f)})` : m;
  });
  let out = html.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi, (m, href) => {
    if (external(href)) return m; const f = resolve(baseDir, href);
    return existsSync(f) ? `<style>${css(readFileSync(f, 'utf8'), dirname(f))}</style>` : m;
  });
  out = out.replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'])/gi, (m, a, src, b) => {
    if (external(src)) return m; const f = resolve(baseDir, src); return existsSync(f) ? a + dataUri(f) + b : m;
  });
  return out;
}

/** Relative references that would break when the page is opened from anywhere else. */
export function relativeLinks(html) {
  const found = [];
  for (const m of html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["']/gi)) if (!external(m[1])) found.push(m[1]);
  for (const m of html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) if (!external(m[1])) found.push(m[1]);
  return found;
}

const startedAsCommand = process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname;
if (startedAsCommand) {
  const [src, out] = process.argv.slice(2);
  if (!src) { console.error('Usage: node scripts/build-mockup.mjs <source.html> [out.html]'); process.exit(2); }
  const from = resolve(src), to = resolve(out || from.replace(/(\.src)?\.html$/, '.standalone.html'));
  const html = inlineLocal(readFileSync(from, 'utf8'), dirname(from));
  const left = relativeLinks(html);
  if (left.length) { console.error(`Still relative after the build (missing files?): ${left.join(', ')}`); process.exit(1); }
  writeFileSync(to, html);
  console.log(`built ${to}`);
}
