const { syncBotGuilds } = require("../utils/api");

module.exports = {
  name: "guildCreate",
  async execute(guild) {
    try {
      await syncBotGuilds(guild.client);
    } catch (error) {
      console.error(`[Bot] Serverbeitritt ${guild.id} konnte nicht synchronisiert werden:`, error.message);
    }
  },
};
