const { getGuildSettings } = require("../utils/api");
<<<<<<< HEAD
const { sendGuildLog } = require("../utils/logging");
=======
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99

module.exports = {
  name: "guildMemberAdd",

  async execute(member) {
<<<<<<< HEAD
    let settings;
    try {
      settings = await getGuildSettings(member.guild.id);
    } catch (error) {
      console.error(`[Welcome] Einstellungen für ${member.guild.id} nicht verfügbar:`, error.message);
      return;
    }

    await sendGuildLog(member.guild, settings?.logChannelId, {
      title: "Mitglied beigetreten",
      description: `**Mitglied:** ${member.user.tag} (${member.id})`,
      color: 0x62bd8b,
    });

    if (!settings?.welcomeEnabled) return;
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
=======
    const settings = await getGuildSettings(member.guild.id);

    if (!settings?.welcome || !settings.welcomeChannel) return;

    const channel = member.guild.channels.cache.get(settings.welcomeChannel);
    if (!channel) return;

    const message = (settings.welcomeMessage || "👋 Willkommen {user}!")
      .replace("{user}", member.user)
      .replace("{server}", member.guild.name);

    channel.send(message).catch(() => {});
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99
  },
};
