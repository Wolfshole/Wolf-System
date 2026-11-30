export function filterBotGuildsForSession(session, botGuilds) {
  const manageableGuildIds = new Set(session.guilds.map((guild) => guild.id));
  return botGuilds
    .filter((guild) => manageableGuildIds.has(guild.guild_id))
    .map((guild) => guild.guild_id);
}
