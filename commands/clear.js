const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { isCommandEnabled } = require("../utils/api");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("clear")
    .setDescription("Löscht mehrere Nachrichten im aktuellen Kanal")
    .addIntegerOption((option) => option.setName("anzahl").setDescription("Anzahl (1 bis 100)").setMinValue(1).setMaxValue(100).setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  async execute(interaction) {
    if (!await isCommandEnabled(interaction.guild.id, "clear")) {
      return interaction.reply({ content: "Das Moderations-Modul ist deaktiviert.", ephemeral: true });
    }
    if (!interaction.channel?.isTextBased() || !interaction.channel.bulkDelete) {
      return interaction.reply({ content: "Dieser Command kann nur in einem Textkanal verwendet werden.", ephemeral: true });
    }
    try {
      const amount = interaction.options.getInteger("anzahl");
      const deleted = await interaction.channel.bulkDelete(amount, true);
      return interaction.reply({ content: `${deleted.size} Nachrichten wurden gelöscht.`, ephemeral: true });
    } catch {
      return interaction.reply({ content: "Nachrichten konnten nicht gelöscht werden. Prüfe meine Berechtigungen.", ephemeral: true });
    }
  },
};
