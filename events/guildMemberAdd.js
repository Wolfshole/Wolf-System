const { getGuildSettings } = require("../utils/api");
const { sendGuildLog } = require("../utils/logging");

module.exports = {
  name: "guildMemberAdd",

  async execute(member) {
    let settings;
    try {
      settings = await getGuildSettings(member.guild.id);
    } catch (error) {
      console.error(`[Welcome] Einstellungen für ${member.guild.id} nicht verfügbar:`, error.message);
      return;
    }

    if (settings?.modules?.logging !== false) {
      await sendGuildLog(member.guild, settings?.logChannelId, {
        title: "Mitglied beigetreten",
        description: `**Mitglied:** ${member.user.tag} (${member.id})`,
        color: 0x62bd8b,
      });
    }

    if (settings?.modules?.welcome === false) return;
    if (!settings.welcomeChannel) {
      console.warn(`[Welcome] Kein Kanal für Server ${member.guild.id} konfiguriert.`);
      return;
    }

    let channel;
    try {
      channel = await member.guild.channels.fetch(settings.welcomeChannel);
    } catch (error) {
      console.error(`[Welcome] Kanal ${settings.welcomeChannel} konnte nicht geladen werden:`, error.message);
      return;
    }
    if (!channel?.isTextBased() || !channel.isSendable()) {
      console.warn(`[Welcome] Kanal ${settings.welcomeChannel} ist nicht beschreibbar.`);
      return;
    }

    const message = (settings.welcomeMessage || "👋 Willkommen {user}!")
      .replaceAll("{user}", member.toString())
      .replaceAll("{server}", member.guild.name);

    try {
      await channel.send(message);
    } catch (error) {
      console.error(`[Welcome] Nachricht konnte in ${channel.id} nicht gesendet werden:`, error.message);
    }
  },
};
