// Writes docs/usable/latest.md (+ latest/result.json) from one run of `npm run usable`.
import fs from 'node:fs';
import path from 'node:path';

const RULES = {
  language: 'English in his Hebrew chat',
  codes: 'Internal codes, raw errors, paths or commands on his screen',
  'dead-ref': 'A line names a button that is not there',
  button: 'A button that does nothing or answers with an error',
  status: 'A status that contradicts what is really running',
  counts: 'Counts that disagree',
  crowded: 'More than one thing asking for him at once on the phone',
  'no-reply': 'A message of his with no reply, no question and no failure line',
  frozen: 'The whole app stopped answering',
  'one-folder-freezes-all': 'One bot folder that stops answering freezes the other bots',
};

const sentenceOf = (r) => {
  const own = r.expects.find((e) => !e.ok);
  if (own) return own.text;
  const u = r.universal[0];
  return u ? u.text : 'Failed.';
};

export function writeReport({ out, results, screenFailures, startedAt, commit, bots, pageErrors = [], disk = null }) {
  const core = results.filter((r) => r.core);
  const coreRan = core.filter((r) => r.verdict !== 'could-not-run');
  const coreFail = core.filter((r) => r.verdict === 'fail');
  const coreCannot = core.filter((r) => r.verdict === 'could-not-run');
  const usable = coreFail.length === 0 && coreCannot.length === 0;
  const topLine = usable
    ? `USABLE TODAY: YES (all ${core.length} core journeys pass)`
    : `USABLE TODAY: NO (${coreFail.length} of ${core.length} core journeys fail${coreCannot.length ? `, ${coreCannot.length} could not run` : ''})`;
  const rank = (a, b) => (b.expects.filter((e) => !e.ok).length - a.expects.filter((e) => !e.ok).length) || (b.universal.length - a.universal.length);
  const pic = (r) => (r.shot ? `\n\n   ![${r.id}](latest/${r.shot})` : '');
  const item = (r, i) => `${i + 1}. **${r.id} ${r.title}** (${r.size === 'desk' ? 'computer' : r.size === 'desktop-app' ? 'desktop app' : 'phone'}): ${sentenceOf(r)}${
    r.expects.filter((e) => !e.ok).length > 1 ? `\n   Also: ${r.expects.filter((e) => !e.ok).slice(1).map((e) => e.text).join(' ')}` : ''}${
    r.universal.length ? `\n   On the same screens: ${r.universal.length} screen-check failure${r.universal.length > 1 ? 's' : ''} (${[...new Set(r.universal.map((u) => RULES[u.rule] || u.rule))].join('; ')}).` : ''}${pic(r)}`;

  const lines = [];
  lines.push(`# ${topLine}`, '');
  lines.push(`Run ${startedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC on code \`${commit}\`, against copies of his chats with ${bots.map((b) => b.name).join(' and ')}. Strict: when unsure whether he would call it working, it fails.`, '');
  if (disk?.stuck) lines.push(`**The run stopped early:** the ${disk.device} drive had work stuck for 10 seconds at ${disk.stuck}, so the run stopped to protect the machine. Journeys after that point are "could not run".`, "");
  if (disk) lines.push(`Disk watch: ${disk.device}, ${disk.stuck ? "work got stuck" : "no stuck work during the run"}; worst disk pressure ${disk.worstIoPressure}% (10-second average).`, "");
  lines.push('## Core journeys that fail, worst first', '');
  if (!coreFail.length) lines.push('None.', '');
  else { coreFail.sort(rank).forEach((r, i) => lines.push(item(r, i), '')); }
  const comfortFail = results.filter((r) => !r.core && r.verdict === 'fail').sort(rank);
  lines.push('## Comfort journeys that fail', '');
  if (!comfortFail.length) lines.push('None.', '');
  else comfortFail.forEach((r, i) => lines.push(item(r, i), ''));
  const cannot = results.filter((r) => r.verdict === 'could-not-run');
  lines.push('## Could not run', '');
  if (!cannot.length) lines.push('None.', '');
  else cannot.forEach((r) => lines.push(`- **${r.id} ${r.title}**${r.core ? ' (core)' : ''}: ${r.cannot}`));
  lines.push('');
  lines.push('## Screen checks (every screen the run met)', '');
  const byRule = {};
  for (const f of screenFailures) (byRule[f.rule] ||= []).push(f);
  if (!screenFailures.length) lines.push('No screen failed a check.', '');
  for (const [rule, list] of Object.entries(byRule)) {
    lines.push(`### ${RULES[rule] || rule}: ${list.length}`, '');
    for (const f of list.slice(0, 8)) lines.push(`- ${f.text} (${f.journey}${f.shot ? `, [picture](latest/${f.shot})` : ''})`);
    if (list.length > 8) lines.push(`- …and ${list.length - 8} more (see latest/result.json)`);
    lines.push('');
  }
  lines.push('## All journeys', '', '| id | journey | kind | size | result | seconds |', '|---|---|---|---|---|---|');
  for (const r of results) lines.push(`| ${r.id} | ${r.title} | ${r.core ? 'core' : 'comfort'} | ${r.size === 'desk' ? 'computer' : r.size} | ${r.verdict === 'pass' ? 'pass' : r.verdict === 'fail' ? '**fail**' : 'could not run'} | ${r.seconds ?? ''} |`);
  lines.push('', `Core journeys that ran: ${coreRan.length} of ${core.length}. Journeys defined in [daily-journeys.md](daily-journeys.md). Rerun with \`npm run usable\`.`);
  if (pageErrors.length) lines.push('', `Page errors seen by the browser: ${[...new Set(pageErrors)].slice(0, 5).map((e) => `"${e}"`).join(', ')}`);
  fs.mkdirSync(path.join(out, 'latest'), { recursive: true });
  fs.writeFileSync(path.join(out, 'latest.md'), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(out, 'latest', 'result.json'), JSON.stringify({ topLine, usable, commit, startedAt, results, screenFailures }, null, 1));
  return { topLine, coreFailed: coreFail.length > 0 || coreCannot.length > 0 };
}
