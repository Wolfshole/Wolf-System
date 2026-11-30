const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { isCommandEnabled } = require("../utils/api");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("mute")
    .setDescription("Mutet einen Nutzer")
    .addUserOption((option) =>
      option.setName("user").setDescription("Der Nutzer").setRequired(true),
    )
    .addIntegerOption((option) =>
      option
        .setName("minuten")
        .setDescription("Dauer in Minuten")
        .setRequired(true),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    const guildId = interaction.guild.id;

    // API Check
    const enabled = await isCommandEnabled(guildId, "mute");
    if (!enabled) {
      return interaction.reply({
        content: "❌ Der `/mute` Command ist auf diesem Server deaktiviert.",
        ephemeral: true,
      });
    }

    const target = interaction.options.getUser("user");
    const minutes = interaction.options.getInteger("minuten");

    if (
      !interaction.member.permissions.has(PermissionFlagsBits.ModerateMembers)
    ) {
      return interaction.reply({
        content: "Keine Berechtigung!",
        ephemeral: true,
      });
    }

    try {
      const member = await interaction.guild.members.fetch(target.id);
      await member.timeout(minutes * 60 * 1000, "Gemutet per Command");
      await interaction.reply({
        content: `✅ ${target.tag} wurde für ${minutes} Minuten gemutet.`,
        ephemeral: true,
      });
    } catch (error) {
      await interaction.reply({
        content: "Fehler beim Muten!",
        ephemeral: true,
      });
    }
  },
};
