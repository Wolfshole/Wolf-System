const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { getModerationCommandAccess, recordModerationActivity } = require("../utils/api");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("clear")
    .setDescription("Löscht mehrere Nachrichten im aktuellen Kanal")
    .addIntegerOption((option) => option.setName("anzahl").setDescription("Anzahl (1 bis 100)").setMinValue(1).setMaxValue(100).setRequired(true))
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    const access = await getModerationCommandAccess(
      interaction,
      "clear",
      PermissionFlagsBits.ManageMessages,
    );
    if (!access.enabled) {
      return interaction.reply({ content: "Das Moderations-Modul ist deaktiviert.", ephemeral: true });
    }
    if (!access.authorized) {
      return interaction.reply({ content: "Du hast keine Berechtigung für diesen Befehl.", ephemeral: true });
    }
    if (!interaction.channel?.isTextBased() || !interaction.channel.bulkDelete) {
      return interaction.reply({ content: "Dieser Command kann nur in einem Textkanal verwendet werden.", ephemeral: true });
    }
    try {
      const amount = interaction.options.getInteger("anzahl");
      const deleted = await interaction.channel.bulkDelete(amount, true);
      void recordModerationActivity({
        guildId: interaction.guild.id,
        moderatorId: interaction.user.id,
        action: "clear",
        reason: `${deleted.size} Nachrichten in #${interaction.channel.name}`,
      });
      return interaction.reply({ content: `${deleted.size} Nachrichten wurden gelöscht.`, ephemeral: true });
    } catch {
      return interaction.reply({ content: "Nachrichten konnten nicht gelöscht werden. Prüfe meine Berechtigungen.", ephemeral: true });
    }
  },
};
