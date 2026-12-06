#!/usr/bin/env python3
"""Real-use scorecard: what Noam actually experienced in the bot chats, read-only.

Counts the failures he reports, straight from live chat records, not from tests:
silent bots, slow answers, results that never reached him, failed hand-offs,
errors, duplicate routine firings and noise. Run after every ship and compare
with the window before it. Conversation bodies are never printed.

  python3 scripts/real-use-scorecard.py --since 2026-10-31T00:00 [--until ...]
"""
import argparse
import datetime as dt
import json
import subprocess
from pathlib import Path
from zoneinfo import ZoneInfo

ZONE = ZoneInfo('Asia/Jerusalem')
SLOW_MIN = 15          # an answer later than this counts as slow
STUCK_RESULT_MIN = 10  # a finished helper result not handed over after this counts as stuck


def ms(text):
    return dt.datetime.fromisoformat(text).replace(tzinfo=ZONE).timestamp() * 1000


def token_use(db_path, start, end):
    """S2.5 (D70): tokens per bot in the window, from the token record. Claude rows are per turn; Codex rows count only proven intervals."""
    import sqlite3
    out = {}
    try:
        db = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True)
    except sqlite3.Error:
        return out
    lo = dt.datetime.fromtimestamp(start / 1000, dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S')
    hi = dt.datetime.fromtimestamp(end / 1000, dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S')
    for name, provider, payload in db.execute(
            "select bot_name, provider, payload from agent_events where event_type='token_usage' and created_at >= ? and created_at < ?", (lo, hi)):
        try:
            p = json.loads(payload)
        except ValueError:
            continue
        if provider == 'codex':
            iv = p.get('interval') or {}
            if iv.get('status') != 'interval':
                continue
            n = (iv.get('inputTokens') or 0) + (iv.get('outputTokens') or 0)
        else:
            n = (p.get('inputTokens') or 0) + (p.get('outputTokens') or 0)
        t = out.setdefault(name, {'tokens': 0, 'turns': 0})
        t['tokens'] += n
        t['turns'] += 1
    return out


def chat_lines(bot_dir):
    """Every bot's chat through the one reader the app uses (chat-rows.mjs -> chat-store), whether it lives in the old file or the
    record. If it cannot be read the scorecard stops and names the bot: a chat it cannot see must never be counted as a quiet one."""
    name = bot_dir.name
    try:
        name = json.loads((bot_dir / 'bot.json').read_text()).get('name') or name
    except (OSError, ValueError):
        pass
    if not (bot_dir / 'chat-store.json').exists():
        if (bot_dir / 'record').exists():
            raise SystemExit(f'{name} ({bot_dir.name}) has a record but no store marker, so its chat cannot be read and nothing is scored.')
        if not (bot_dir / 'chat.jsonl').exists():
            return []   # a bot that has never had a conversation
    out = subprocess.run(['node', str(Path(__file__).resolve().parent / 'chat-rows.mjs'), str(bot_dir)], capture_output=True, text=True)
    if out.returncode != 0:
        raise SystemExit(f'The chat of {name} ({bot_dir.name}) could not be read, so nothing is scored: {out.stderr.strip()[-300:]}')
    return out.stdout.split('\n')


def live_copy_problem(config):
    """A copy that differs from the live release's must not score his real chats (an old copy once dropped the coach as quiet).
    Checked for his real config, or when TF_SCORECARD_CHECK_COPY=1; the live release comes from the bridge service's settings."""
    import os
    import re
    if config != Path.home() / '.config/termcontrol' and os.environ.get('TF_SCORECARD_CHECK_COPY') != '1':
        return None
    release = os.environ.get('TF_LIVE_RELEASE')
    if not release:
        for conf in sorted((Path.home() / '.config/systemd/user/termcontrol.service.d').glob('*.conf')):
            m = re.search(r'(\S+?)/termcontrol/bridge/server\.mjs', conf.read_text())
            if m:
                release = m.group(1)
    if not release:
        return None   # no bot service on this machine (a private home): there is no live copy to differ from
    live = Path(release) / 'scripts/real-use-scorecard.py'
    here = Path(__file__).resolve()
    if here == live.resolve() or (live.exists() and live.read_bytes() == here.read_bytes()):
        return None
    return f'This copy of the scorecard ({here}) differs from the live release\'s, so it may misread his chats. Run that one: python3 {live} ...'


def score(bot_dir, start, end, now):
    bot = json.loads((bot_dir / 'bot.json').read_text())
    # S2.24: helper events have their own store; an old single bot.json still carries them itself.
    if isinstance(bot.get('storeRevs'), dict) and (bot_dir / 'helper-events.json').exists():
        try:
            bot.update(json.loads((bot_dir / 'helper-events.json').read_text()).get('data', {}))
        except ValueError:
            pass
    rows, everything = [], []
    for line in chat_lines(bot_dir):
        try:
            row = json.loads(line)
        except ValueError:
            continue
        everything.append(row)
        if isinstance(row.get('at'), (int, float)) and start <= row['at'] < end:
            rows.append(row)
    s = {'bot': bot.get('name') or bot['id'], 'owner': 0, 'silent': 0, 'slow': 0, 'answers': 0,
         'errors': 0, 'not_delivered': 0, 'failed_starts': 0, 'stuck_results': 0, 'same_minute_owner': 0, 'activity': 0,
         # S2.66 (manager rule 9): what he actually sat through. Seconds from his message to the first thing he could see,
         # and questions to him that nobody has answered.
         'longest_wait_s': 0, 'open_questions': 0, 'oldest_question_min': 0,
         # E-25: a next step the bot stated and did not keep (withdrawn by the bridge after its wakes, or still open after them).
         'promises': 0,
         # S2.160 (TF-252): his messages the admission gate holds now (whenever sent), and those with no open question to him.
         'held': 0, 'held_silent': 0}
    last_owner_minute = None
    for i, row in enumerate(rows):
        role, text = row.get('role'), str(row.get('text', ''))
        s['answers'] += role == 'bot'
        # A held reply ("Reply held: ...") is the bot's own correction note; the chat folds it into the work steps and Noam
        # never sees an error when the real reply follows before his next message (pc-helper 9 Nov 23:23). Count it only when none did.
        if role == 'error' and (row.get('publication') or {}).get('state') == 'rejected':
            nxt_owner = next((r['at'] for r in rows[i + 1:] if r.get('role') == 'operator'), float('inf'))
            if any(r.get('role') == 'bot' and r.get('text') and r['at'] < nxt_owner for r in rows[i + 1:]):
                continue
        s['errors'] += role == 'error'
        s['activity'] += role == 'activity'
        s['not_delivered'] += 'NOT delivered' in text
        s['failed_starts'] += role == 'handoff' and text.strip().lower().startswith('not started:')
        if role != 'operator':
            continue
        s['owner'] += 1
        minute = int(row['at'] // 60000)
        s['same_minute_owner'] += minute == last_owner_minute
        last_owner_minute = minute
        later = rows[i + 1:]
        sign = next((r['at'] for r in later if r.get('role') == 'bot' or (r.get('role') == 'activity' and r.get('progress'))), None)
        if sign is not None:
            s['longest_wait_s'] = max(s['longest_wait_s'], round((sign - row['at']) / 1000))
        nxt = next((r['at'] for r in later if r.get('role') == 'operator'), float('inf'))
        answer = next((r for r in later if r.get('role') == 'bot' and r['at'] < nxt), None)
        if answer is None:
            # no reply before his next message (or before now): only an error is not "silent"
            if not any(r.get('role') == 'error' and r['at'] < nxt for r in later):
                s['silent'] += 1
        elif (answer['at'] - row['at']) / 60000 > SLOW_MIN:
            s['slow'] += 1
    for row in rows:
        if row.get('role') == 'commitment' and ((row.get('state') == 'withdrawn' and row.get('by') == 'bridge')
                                                or (row.get('state') == 'open' and (row.get('wakes') or 0) >= COMMITMENT_WAKES)):
            s['promises'] += 1
    answered = {r.get('answerTo') for r in rows if r.get('role') == 'operator'} | {r.get('questionId') for r in rows if r.get('role') == 'question-resolution'}
    for row in rows:
        if row.get('role') == 'bot' and row.get('question') and not row.get('withdrawn') and row.get('id') not in answered:
            s['open_questions'] += 1
            s['oldest_question_min'] = max(s['oldest_question_min'], round((now - row['at']) / 60000))
    s['held'], s['held_silent'] = held_owner(everything)
    for event in bot.get('helperEvents', {}).values():
        at = event.get('at', 0)
        # 7 Nov: a 'closeability' event is a notice ("this terminal became closeable"); it owes Noam no result and stays observed by design.
        if event.get('identity', {}).get('kind', 'completion') != 'completion':
            continue
        if start <= at < end and event.get('state') == 'observed' and (now - at) / 60000 > STUCK_RESULT_MIN:
            s['stuck_results'] += 1
    return s


COMMITMENT_WAKES = 2  # termcontrol/bridge/commitments.mjs


def held_owner(rows):
    """S2.160: open waiting rows the owner admission gate holds, and how many have no open question card about them."""
    def hold(row):
        return (row.get('ownerAdmission') or {}).get('hold') or row.get('ownerAdmissionHold')
    closed = {r.get('answerTo') for r in rows if r.get('role') == 'operator'} | {
        r.get('questionId') for r in rows if r.get('role') == 'question-resolution' and r.get('resolution') in ('answered', 'dismissed')}
    asked = {(r.get('ownerHold') or {}).get('entryId') for r in rows
             if r.get('role') == 'bot' and r.get('question') and r.get('ownerHold') and r.get('id') not in closed}
    held = [r for r in rows if r.get('entry') == 'waiting' and r.get('state') == 'open' and hold(r)]
    return len(held), sum(1 for r in held if r.get('id') not in asked)


def share_pct(results):
    """D70: each bot's percent of the window's total tokens (0 when nothing was measured)."""
    total = sum(r['k_tokens'] for r in results)
    for r in results:
        r['share_pct'] = round(100 * r['k_tokens'] / total) if total else 0
    return results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--since', required=True, help='local time, e.g. 2026-10-31T00:00')
    parser.add_argument('--until', help='local time; default now')
    parser.add_argument('--config', type=Path, default=Path.home() / '.config/termcontrol')
    parser.add_argument('--json', action='store_true')
    parser.add_argument('--events-db', type=Path, default=Path(__file__).resolve().parent.parent / 'termcontrol/data/agent_events.db')
    args = parser.parse_args()
    problem = live_copy_problem(args.config)
    if problem:
        import sys
        print(problem, file=sys.stderr)
        raise SystemExit(2)
    now = dt.datetime.now(ZONE).timestamp() * 1000
    start, end = ms(args.since), ms(args.until) if args.until else now
    # Every bot he talked to: the listed ones and the removed ones (the bridge's "Remove bot" moves a folder to bots/archived/;
    # 28 Nov, two bots he wrote to vanished from the scorecard that way). A removed bot is read the same way and marked.
    bots = sorted((args.config / 'bots').glob('*/bot.json')) + sorted((args.config / 'bots' / 'archived').glob('*/bot.json'))
    results = []
    for f in bots:
        r = score(f.parent, start, end, now)
        r['name'], r['removed'] = r['bot'], f.parent.parent.name == 'archived'
        if r['removed']:
            r['bot'] = f"{r['bot']} (removed)"
        results.append(r)
    use = token_use(args.events_db, start, end)
    for r in results:
        t = use.get(r['name'], {'tokens': 0, 'turns': 0})
        r['turns'], r['k_tokens'] = t['turns'], round(t['tokens'] / 1000)
        r['k_per_turn'] = round(t['tokens'] / t['turns'] / 1000) if t['turns'] else 0
    results = [r for r in results if r['owner'] or r['errors'] or r['answers'] or r['stuck_results'] or r['promises'] or r['failed_starts'] or r['held']]
    share_pct(results)
    if args.json:
        print(json.dumps(results, indent=2))
        return
    cols = ['owner', 'silent', 'held', 'held_silent', 'slow', 'stuck_results', 'not_delivered', 'failed_starts', 'errors', 'promises', 'same_minute_owner', 'answers', 'activity', 'turns', 'k_tokens', 'share_pct', 'k_per_turn']
    print('bot'.ljust(30) + ''.join(c[:13].rjust(14) for c in cols))
    for r in results:
        print(r['bot'][:29].ljust(30) + ''.join(str(r[c]).rjust(14) for c in cols))
    total = {c: sum(r[c] for r in results) for c in cols}
    total['k_per_turn'] = round(total['k_tokens'] / total['turns']) if total['turns'] else 0
    total['share_pct'] = 100 if total['k_tokens'] else 0
    print('TOTAL'.ljust(30) + ''.join(str(total[c]).rjust(14) for c in cols))
    # S2.5 (D70): the measure for smaller turns is tokens per day, so the window's total is also shown per 24 hours.
    hours = max((end - start) / 3600000, 1 / 60)
    print(f"\nTokens: {total['k_tokens']}k in {hours:.1f} h = {round(total['k_tokens'] * 24 / hours)}k per day, {total['k_per_turn']}k per turn")
    # S2.66: the longest he waited for a first visible sign after a message, and questions to him still open.
    slowest = max(results, key=lambda r: r['longest_wait_s'], default=None)
    if slowest and slowest['longest_wait_s']:
        print(f"Longest wait for a first sign: {slowest['longest_wait_s']} s ({slowest['bot']})")
    asked = sum(r['open_questions'] for r in results)
    if asked:
        print(f"Open questions to him: {asked} (oldest {max(r['oldest_question_min'] for r in results)} min)")
    # S2.93: taps on a chat button that did nothing, and answers that failed to send, as the page itself recorded them.
    lost = []
    try:
        for line in (args.config / 'tap-trace.jsonl').read_text().splitlines():
            row = json.loads(line)
            if start <= row.get('at', 0) < end:
                lost.append(row)
    except (OSError, ValueError):
        pass
    if lost:
        reasons = sorted({f"{r.get('kind')}: {r.get('why')}" for r in lost})
        print(f"Taps that did nothing or failed to send: {len(lost)} ({'; '.join(reasons)[:200]})")
    if total['held']:
        print(f"Held owner messages: {total['held']} ({total['held_silent']} with no question to him)")
    bad = total['silent'] + total['held_silent'] + total['slow'] + total['stuck_results'] + total['not_delivered'] + total['failed_starts'] + total['errors'] + total['promises']
    print(f"\nThings Noam would have hit: {bad} (silent {total['silent']}, held with no question {total['held_silent']}, slow {total['slow']}, "
          f"results never reached him {total['stuck_results']}, failed hand-offs {total['not_delivered']}, failed starts {total['failed_starts']}, errors {total['errors']}, "
          f"promises not kept {total['promises']})")


if __name__ == '__main__':
    main()
