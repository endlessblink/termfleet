import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function writeRequirementsAdvisory(file, value) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally { try { fs.unlinkSync(temporary); } catch {} }
}

/** Advisory only: never changes canonical request status or grants tool authority. */
export function requirementsAdvisory(env) {
  const file = env.TERMFLEET_REQUIREMENTS_ADVISORY;
  if (!file || !path.isAbsolute(file) || path.basename(file) !== '.requirements-write-advisory.json'
    || !env.TERMFLEET_BOT_TURN_ID || !env.TERMFLEET_BOT_GENERATION_ID) return null;
  try {
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    let value;
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.size > 4096 || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) return null;
      value = JSON.parse(fs.readFileSync(fd, 'utf8'));
    } finally { fs.closeSync(fd); }
    if (value.botId !== env.TERMFLEET_BOT_ID || value.turnId !== env.TERMFLEET_BOT_TURN_ID
      || value.generationId !== env.TERMFLEET_BOT_GENERATION_ID || value.code !== 'requirements_write_unavailable'
      || typeof value.reported !== 'boolean' || !Array.isArray(value.ids) || value.ids.length > 100
      || !value.ids.length || value.ids.some(id => !/^R-\d+$/.test(id))) return null;
    return { ...value, report() { try { writeRequirementsAdvisory(file, { ...value, reported: true }); return true; } catch { return false; } } };
  } catch { return null; }
}
