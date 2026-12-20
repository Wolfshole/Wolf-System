const { getGuildSettings, requestTeamRosterRefresh } = require("../utils/api");
const { sendGuildLog } = require("../utils/logging");

module.exports = {
  name: "guildMemberRemove",

  async execute(member) {
    requestTeamRosterRefresh(member.guild.id);

    let settings;
    try {
      settings = await getGuildSettings(member.guild.id);
    } catch (error) {
      console.error(`[Leave] Einstellungen für ${member.guild.id} nicht verfügbar:`, error.message);
      return;
    }

    if (settings?.modules?.logging !== false) {
      await sendGuildLog(member.guild, settings?.logChannelId, {
        title: "Mitglied ausgetreten",
        description: `**Mitglied:** ${member.user.tag} (${member.id})`,
        color: 0xd16c75,
      });
    }

    if (settings?.modules?.welcome === false) return;
    if (!settings.leaveChannel) {
      console.warn(`[Leave] Kein Kanal für Server ${member.guild.id} konfiguriert.`);
      return;
    }

    let channel;
    try {
      channel = await member.guild.channels.fetch(settings.leaveChannel);
    } catch (error) {
      console.error(`[Leave] Kanal ${settings.leaveChannel} konnte nicht geladen werden:`, error.message);
      return;
    }
    if (!channel?.isTextBased() || !channel.isSendable()) {
      console.warn(`[Leave] Kanal ${settings.leaveChannel} ist nicht beschreibbar.`);
      return;
    }

    const message = (
      settings.leaveMessage || "😢 {user} hat den Server verlassen."
    )
      .replaceAll("{user}", member.user.tag)
      .replaceAll("{server}", member.guild.name);

    try {
      await channel.send(message);
    } catch (error) {
      console.error(`[Leave] Nachricht konnte in ${channel.id} nicht gesendet werden:`, error.message);
    }
  },
};
