const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { getModerationCommandAccess, recordModerationActivity } = require("../utils/api");
const {
  BLACKLISTED_TARGET_ERROR,
  fetchGuildMemberForModeration,
  isModerationTargetBlacklisted,
} = require("../utils/moderation");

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
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    const access = await getModerationCommandAccess(
      interaction,
      "mute",
      PermissionFlagsBits.ModerateMembers,
    );
    if (!access.enabled) {
      return interaction.reply({
        content: "❌ Der `/mute` Command ist auf diesem Server deaktiviert.",
        ephemeral: true,
      });
    }
    if (!access.authorized) {
      return interaction.reply({
        content: "Keine Berechtigung!",
        ephemeral: true,
      });
    }

    const target = interaction.options.getUser("user");
    const minutes = interaction.options.getInteger("minuten");
    let member;
    try {
      member = await fetchGuildMemberForModeration(interaction.guild, target.id);
    } catch (error) {
      console.error(`[Moderation] Zielrollen für Mute konnten nicht geprüft werden (${target.id}):`, error);
      return interaction.reply({
        content: "Die Rollen des Nutzers konnten nicht geprüft werden. Es wurde kein Mute ausgeführt.",
        ephemeral: true,
      });
    }
    if (!member) {
      return interaction.reply({
        content: "Der Nutzer ist nicht auf diesem Server.",
        ephemeral: true,
      });
    }
    if (isModerationTargetBlacklisted(member, access.blacklistedRoleIds)) {
      return interaction.reply({ content: BLACKLISTED_TARGET_ERROR, ephemeral: true });
    }

    try {
      await member.timeout(minutes * 60 * 1000, "Gemutet per Command");
      void recordModerationActivity({
        guildId: interaction.guild.id,
        moderatorId: interaction.user.id,
        targetId: target.id,
        action: "mute",
        reason: `Dauer: ${minutes} Minuten`,
      });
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
