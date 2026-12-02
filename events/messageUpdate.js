const { getGuildSettings } = require("../utils/api");
const { sendGuildLog } = require("../utils/logging");

module.exports = {
  name: "messageUpdate",
  async execute(oldMessage, newMessage) {
    if (
      !newMessage.guild ||
      oldMessage.partial ||
      newMessage.partial ||
      newMessage.author?.bot ||
      oldMessage.content === newMessage.content
    ) {
      return;
    }

    try {
      const settings = await getGuildSettings(newMessage.guild.id);
      if (settings.modules?.logging === false) return;
      await sendGuildLog(newMessage.guild, settings.logChannelId, {
        title: "Nachricht bearbeitet",
        description: [
          `**Autor:** ${newMessage.author?.tag || "Unbekannt"} (${newMessage.author?.id || "unbekannt"})`,
          `**Kanal:** <#${newMessage.channelId}>`,
          `**Vorher:**\n${oldMessage.content || "(leer)"}`,
          `**Nachher:**\n${newMessage.content || "(leer)"}`,
        ].join("\n"),
      });
    } catch (error) {
      console.error(`[Logging] Einstellungen für ${newMessage.guild.id} konnten nicht geladen werden:`, error.message);
    }
  },
};
