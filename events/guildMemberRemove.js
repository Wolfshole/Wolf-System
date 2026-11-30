const { getGuildSettings } = require("../utils/api");
<<<<<<< HEAD
const { sendGuildLog } = require("../utils/logging");
=======
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99

module.exports = {
  name: "guildMemberRemove",

  async execute(member) {
<<<<<<< HEAD
    let settings;
    try {
      settings = await getGuildSettings(member.guild.id);
    } catch (error) {
      console.error(`[Leave] Einstellungen für ${member.guild.id} nicht verfügbar:`, error.message);
      return;
    }

    await sendGuildLog(member.guild, settings?.logChannelId, {
      title: "Mitglied ausgetreten",
      description: `**Mitglied:** ${member.user.tag} (${member.id})`,
      color: 0xd16c75,
    });

    if (!settings?.leaveEnabled) return;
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
=======
    const settings = await getGuildSettings(member.guild.id);

    if (!settings?.welcome || !settings.leaveChannel) return;

    const channel = member.guild.channels.cache.get(settings.leaveChannel);
    if (!channel) return;
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99

    const message = (
      settings.leaveMessage || "😢 {user} hat den Server verlassen."
    )
<<<<<<< HEAD
      .replaceAll("{user}", member.user.tag)
      .replaceAll("{server}", member.guild.name);

    try {
      await channel.send(message);
    } catch (error) {
      console.error(`[Leave] Nachricht konnte in ${channel.id} nicht gesendet werden:`, error.message);
    }
=======
      .replace("{user}", member.user.tag)
      .replace("{server}", member.guild.name);

    channel.send(message).catch(() => {});
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99
  },
};
