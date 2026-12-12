const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { getModerationCommandAccess, recordModerationActivity } = require("../utils/api");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("unban")
    .setDescription("Hebt einen Bann über eine Discord-ID auf")
    .addStringOption((option) => option.setName("user_id").setDescription("Discord-ID des Nutzers").setRequired(true))
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    const access = await getModerationCommandAccess(
      interaction,
      "unban",
      PermissionFlagsBits.BanMembers,
    );
    if (!access.enabled) {
      return interaction.reply({ content: "Das Moderations-Modul ist deaktiviert.", ephemeral: true });
    }
    if (!access.authorized) {
      return interaction.reply({ content: "Du hast keine Berechtigung für diesen Befehl.", ephemeral: true });
    }
    const userId = interaction.options.getString("user_id").trim();
    if (!/^\d{16,20}$/.test(userId)) {
      return interaction.reply({ content: "Bitte gib eine gültige Discord-ID ein.", ephemeral: true });
    }
    try {
      await interaction.guild.bans.remove(userId, `Moderator: ${interaction.user.tag}`);
      void recordModerationActivity({
        guildId: interaction.guild.id,
        moderatorId: interaction.user.id,
        targetId: userId,
        action: "unban",
      });
      return interaction.reply({ content: `Der Bann für <@${userId}> wurde aufgehoben.`, ephemeral: true });
    } catch {
      return interaction.reply({ content: "Der Nutzer ist nicht gebannt oder ich habe keine Berechtigung.", ephemeral: true });
    }
  },
};
