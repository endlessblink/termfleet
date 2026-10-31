# S2.6b design — the move works for any bot (1 Nov 2026)

Goal: the same checked move the coach uses, for any bot, one bot at a time. Nothing about the coach's own move changes (same folder, same web addresses, same switch).

1. **One bot id per piece.** The switch, runtime, old-store guard, history boundary, import and provisioning all take a bot id and name (default: the coach, so every existing test keeps its meaning).
2. **One record folder per bot.** The coach keeps TC_TRIAL_DIR. Any other bot gets `<same parent>/bot-<id>`, created on first use with a seed `runtime.json` (its folder, Claude/Sonnet, 16 helpers). The "fresh copy at every start" path (D90) then imports that bot's real history into a new private record; nothing is imported until the switch is turned on.
3. **Web addresses.** Screen: `/app/trial/?bot=<id>` (no id = the coach). API: `/api/trial-chat/b/<id>/...` (the screen builds it from the `bot` in its address). The bridge keeps one integration per configured bot and rewrites the path before the existing handler sees it.
4. **Opt-in per bot.** `TC_NEW_BASE_BOTS=<id>,<id>` (machine config) names the bots that have a new-base integration. The list row flag (`trial`) is computed per bot.
5. **The automatic move loop** runs per configured bot in the configured order, only when the bot is idle and ready, one bot at a time, and only after the previous bot's move is `on`. The setting `TC_NEW_BASE_MOVE_BOTS` is separate from `TC_NEW_BASE_BOTS`: **no bot besides the coach is moved until the coach has proven it live** (Noam: nothing else moves until the coach has proven it).
6. **Check.** `scripts/private-move-check.mjs <botId>` runs the whole move on a copy of THAT bot's data with a fake provider. Order: Rough-Cut_dev, paper-bot_dev, fine-tuned, then Freelance-desk_dev and Agent-Manager.
