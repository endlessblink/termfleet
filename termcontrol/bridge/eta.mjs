// Noam 2026-11-01 (R-21788): "a failure. I want an eta". Estimates come from how long past agent runs really took (start to recorded finish).
import fs from 'node:fs';
import path from 'node:path';
import { readBotState } from './bot-stores.mjs';

const MIN = 60_000;
/** Durations (ms) of finished agent runs: the helper's start time to its completion event. */
export function durationsFromBots(botsDir) {
  const out = [];
  let ids = [];
  try { ids = fs.readdirSync(botsDir); } catch { return out; }
  for (const id of ids) {
    let bot, helpers;
    try { bot = readBotState(path.join(botsDir, id)); helpers = JSON.parse(fs.readFileSync(path.join(botsDir, id, 'helpers.json'), 'utf8')); } catch { continue; }
    const start = new Map(helpers.filter((h) => h?.paneId && Number(h.at) > 0).map((h) => [h.paneId, Number(h.at)]));
    for (const e of Object.values(bot.helperEvents || {})) {
      if (e?.identity?.kind !== 'completion') continue;
      const from = start.get(e.identity.paneId), to = Number(e.at);
      const d = to - from;
      if (from && to && d >= 30_000 && d <= 8 * 3_600_000) out.push(d);
    }
  }
  return out;
}

const pick = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
const mins = (ms) => Math.max(1, Math.round(ms / MIN));

/** S2.59: structured wait estimate naming who we wait for (machine or Noam), a time range (even with thin history), and slipped-estimate detection. */
export function waitEstimate({ waitingFor = 'machine', runningMs = 0, durations = [] } = {}) {
  const runningMinutes = mins(runningMs);
  if (waitingFor === 'noam') {
    return {
      waitingFor: 'noam',
      runningMinutes,
      minMinutes: null,
      maxMinutes: null,
      slipped: false,
      summary: 'Waiting on Noam for an answer or decision.',
    };
  }
  const sorted = [...durations].sort((a, b) => a - b);
  if (sorted.length < 3) {
    const minMinutes = Math.max(1, 2);
    const maxMinutes = Math.max(minMinutes + 2, 8);
    const slipped = runningMinutes > maxMinutes;
    return {
      waitingFor: 'machine',
      runningMinutes,
      minMinutes,
      maxMinutes,
      slipped,
      summary: slipped
        ? `Waiting on machine (running ${runningMinutes} min — past the initial ${minMinutes}–${maxMinutes} min estimate; still running, will report as soon as it finishes).`
        : `Waiting on machine (running ${runningMinutes} min; typical initial range ${minMinutes}–${maxMinutes} min, thin history).`,
    };
  }
  const typical = pick(sorted, 0.5), slow = pick(sorted, 0.8), fast = pick(sorted, 0.2);
  if (runningMs > slow) {
    return {
      waitingFor: 'machine',
      runningMinutes,
      minMinutes: mins(fast),
      maxMinutes: mins(slow),
      slipped: true,
      summary: `Waiting on machine (running ${runningMinutes} min — slipped past the usual ${mins(typical)} min / ${mins(slow)} min range across ${sorted.length} past runs; will update as soon as state changes).`,
    };
  }
  const minLeft = Math.max(1, mins(fast - runningMs));
  const maxLeft = Math.max(minLeft, mins(slow - runningMs));
  return {
    waitingFor: 'machine',
    runningMinutes,
    minMinutes: minLeft,
    maxMinutes: maxLeft,
    slipped: false,
    summary: `Waiting on machine (running ${runningMinutes} min; about ${minLeft}–${maxLeft} min left based on ${sorted.length} past runs).`,
  };
}

/** The timing line for one running agent, as facts the bot turns into a plain answer. */
export function timingLine(runningMs, durations = []) {
  const running = mins(runningMs);
  const sorted = [...durations].sort((a, b) => a - b);
  if (sorted.length < 3) return `running ${running} min; too few finished runs to estimate: say so plainly and name a time you will check again (in 10 minutes)`;
  const typical = pick(sorted, 0.5), slow = pick(sorted, 0.8), fast = pick(sorted, 0.2);
  if (runningMs > slow) return `running ${running} min; this is longer than 80% of ${sorted.length} past runs (usually ${mins(typical)} min): say it is taking longer than usual, give no promise, and name a time you will check again (in 10 minutes)`;
  const left = Math.max(1, mins(typical - runningMs));
  return `running ${running} min; from ${sorted.length} past runs (usually ${mins(typical)} min, most finish within ${mins(slow)}): about ${left} min left (between ${Math.max(1, mins(fast - runningMs))} and ${Math.max(left, mins(slow - runningMs))}). Give it as an estimate`;
}

/** "usually N minutes" for a hand-off row, or null when too few runs are known. */
export function usualMinutes(durations = []) {
  const sorted = [...durations].sort((a, b) => a - b);
  if (sorted.length < 3) return null;
  return { minutes: Math.max(1, Math.round(pick(sorted, 0.5) / MIN)), runs: sorted.length };
}
