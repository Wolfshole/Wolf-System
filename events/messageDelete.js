const { getGuildSettings } = require("../utils/api");
const { sendGuildLog } = require("../utils/logging");

module.exports = {
  name: "messageDelete",
  async execute(message) {
    if (!message.guild || message.partial || message.author?.bot) return;

    try {
      const settings = await getGuildSettings(message.guild.id);
      if (settings.modules?.logging === false) return;
      await sendGuildLog(message.guild, settings.logChannelId, {
        title: "Nachricht gelöscht",
        description: [
          `**Autor:** ${message.author?.tag || "Unbekannt"} (${message.author?.id || "unbekannt"})`,
          `**Kanal:** <#${message.channelId}>`,
          `**Inhalt:**\n${message.content || "(kein Textinhalt)"}`,
        ].join("\n"),
        color: 0xd16c75,
      });
    } catch (error) {
      console.error(`[Logging] Einstellungen für ${message.guild.id} konnten nicht geladen werden:`, error.message);
    }
  },
};
