// Since commit c0e3a85f a bot's record is only replaced when the writer names the generation it
// replaces; a record whose generation simply differs is refused. A test that needs "the bot was
// replaced under a running task" therefore has to say which generation it is replacing.
export function changeGeneration(bots, bot, generationId, { helperState = false } = {}) {
  const previousGeneration = bots.read(bot.id)?.generationId;
  bot.generationId = generationId;
  const written = helperState ? bots.writeHelperState(bot, { previousGeneration }) : bots.write(bot, { previousGeneration });
  if (written !== true) throw Error('The fixture could not replace the bot generation.');
  return bot;
}
