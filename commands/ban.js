const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");

const { getModerationCommandAccess, recordModerationActivity } = require("../utils/api");
const {
  BLACKLISTED_TARGET_ERROR,
  fetchGuildMemberForModeration,
  isModerationTargetBlacklisted,
} = require("../utils/moderation");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("ban")
    .setDescription("Bannt einen Benutzer vom Server")
    .addUserOption((option) =>
      option
        .setName("user")
        .setDescription("Der Benutzer, den du bannen möchtest.")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("grund")
        .setDescription("Grund für den Ban")
        .setRequired(false),
    )
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    const guildId = interaction.guild.id;

    const access = await getModerationCommandAccess(
      interaction,
      "ban",
      PermissionFlagsBits.BanMembers,
    );
    if (!access.enabled) {
      return interaction.reply({
        content: "❌ Der `/ban` Command ist auf diesem Server deaktiviert.",
        ephemeral: true,
      });
    }
    if (!access.authorized) {
      return interaction.reply({
        content: "Du hast keine Berechtigung für diesen Befehl!",
        ephemeral: true,
      });
    }

    const target = interaction.options.getUser("user");
    const reason =
      interaction.options.getString("grund") || "Kein Grund angegeben";
    let targetMember;
    try {
      targetMember = await fetchGuildMemberForModeration(interaction.guild, target.id);
    } catch (error) {
      console.error(`[Moderation] Zielrollen für Ban konnten nicht geprüft werden (${target.id}):`, error);
      return interaction.reply({
        content: "Die Rollen des Nutzers konnten nicht geprüft werden. Es wurde kein Ban ausgeführt.",
        ephemeral: true,
      });
    }
    if (isModerationTargetBlacklisted(targetMember, access.blacklistedRoleIds)) {
      return interaction.reply({ content: BLACKLISTED_TARGET_ERROR, ephemeral: true });
    }

    try {
      await interaction.guild.members.ban(target, { reason });
      void recordModerationActivity({
        guildId,
        moderatorId: interaction.user.id,
        targetId: target.id,
        action: "ban",
        reason,
      });
      await interaction.reply({
        content: `✅ ${target.tag} wurde gebannt.\n**Grund:** ${reason}`,
        ephemeral: true,
      });
    } catch (error) {
      await interaction.reply({
        content: "❌ Ban fehlgeschlagen. Fehlende Berechtigungen?",
        ephemeral: true,
      });
    }
  },
};
