const { syncBotGuilds } = require("../utils/api");

module.exports = {
  name: "guildDelete",
  async execute(guild) {
    try {
      await syncBotGuilds(guild.client);
    } catch (error) {
      console.error(`[Bot] Serveraustritt ${guild.id} konnte nicht synchronisiert werden:`, error.message);
    }
  },
};
