const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { getModerationCommandAccess, recordModerationActivity } = require("../utils/api");
const {
  BLACKLISTED_TARGET_ERROR,
  fetchGuildMemberForModeration,
  isModerationTargetBlacklisted,
  moderationError,
} = require("../utils/moderation");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("kick")
    .setDescription("Entfernt einen Nutzer vom Server")
    .addUserOption((option) => option.setName("user").setDescription("Zu entfernender Nutzer").setRequired(true))
    .addStringOption((option) => option.setName("grund").setDescription("Grund für den Kick"))
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    const access = await getModerationCommandAccess(
      interaction,
      "kick",
      PermissionFlagsBits.KickMembers,
    );
    if (!access.enabled) {
      return interaction.reply({ content: "Das Moderations-Modul ist deaktiviert.", ephemeral: true });
    }
    if (!access.authorized) {
      return interaction.reply({ content: "Du hast keine Berechtigung für diesen Befehl.", ephemeral: true });
    }
    const user = interaction.options.getUser("user");
    let member;
    try {
      member = await fetchGuildMemberForModeration(interaction.guild, user.id);
    } catch (error) {
      console.error(`[Moderation] Zielrollen für Kick konnten nicht geprüft werden (${user.id}):`, error);
      return interaction.reply({
        content: "Die Rollen des Nutzers konnten nicht geprüft werden. Es wurde kein Kick ausgeführt.",
        ephemeral: true,
      });
    }
    if (isModerationTargetBlacklisted(member, access.blacklistedRoleIds)) {
      return interaction.reply({ content: BLACKLISTED_TARGET_ERROR, ephemeral: true });
    }
    const error = moderationError(interaction, member);
    if (error) return interaction.reply({ content: error, ephemeral: true });

    const reason = interaction.options.getString("grund") || "Kein Grund angegeben";
    await member.kick(`${reason} | Moderator: ${interaction.user.tag}`);
    void recordModerationActivity({
      guildId: interaction.guild.id,
      moderatorId: interaction.user.id,
      targetId: user.id,
      action: "kick",
      reason,
    });
    return interaction.reply({ content: `${user.tag} wurde entfernt. Grund: ${reason}`, ephemeral: true });
  },
};
