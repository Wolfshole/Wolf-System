const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
} = require("discord.js");

const {
  getModerationCommandAccess,
  recordModerationActivity,
  removeTemporaryBan,
  scheduleTemporaryBan,
  storeWarning,
} = require("../utils/api");
const {
  BLACKLISTED_TARGET_ERROR,
  fetchGuildMemberForModeration,
  isModerationTargetBlacklisted,
} = require("../utils/moderation");

async function applyAutomaticWarningAction(interaction, target, escalation, reason) {
  const { guild } = interaction;
  const actionReason = `Automatische Strafe nach Verwarnung: ${reason}`;

  if (escalation.action === "mute") {
    const member = await guild.members.fetch(target.id);
    await member.timeout(
      escalation.mute_duration_minutes * 60 * 1000,
      actionReason,
    );
    return `🔇 ${target.tag} wurde für ${escalation.mute_duration_minutes} Minuten gemutet.`;
  }

  if (escalation.action === "kick") {
    const member = await guild.members.fetch(target.id);
    await member.kick(actionReason);
    return `👢 ${target.tag} wurde vom Server gekickt.`;
  }

  if (escalation.action === "temporary_ban") {
    const expiresAt = Date.now() + escalation.temporary_ban_hours * 60 * 60 * 1000;
    await scheduleTemporaryBan(guild.id, target.id, expiresAt);
    try {
      await guild.members.ban(target.id, { reason: actionReason });
    } catch (error) {
      try {
        await removeTemporaryBan(guild.id, target.id);
      } catch (cleanupError) {
        console.error("[Moderation] Abgebrochener temporärer Bann konnte nicht aus der Ablaufwarteschlange entfernt werden:", cleanupError);
      }
      throw error;
    }
    return `⏳ ${target.tag} wurde für ${escalation.temporary_ban_hours} Stunden gebannt.`;
  }

  if (escalation.action === "permanent_ban") {
    await guild.members.ban(target.id, { reason: actionReason });
    return `🔨 ${target.tag} wurde dauerhaft gebannt.`;
  }

  throw new Error(`Unbekannte automatische Verwarnungsstrafe: ${escalation.action}`);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("warn")
    .setDescription("Verwarnt einen Nutzer")
    .addUserOption((option) =>
      option
        .setName("user")
        .setDescription("Der Nutzer, der verwarnt werden soll")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("grund")
        .setDescription("Grund für die Verwarnung")
        .setMaxLength(500)
        .setRequired(true),
    )
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    const guildId = interaction.guild.id;

    const access = await getModerationCommandAccess(
      interaction,
      "warn",
      PermissionFlagsBits.KickMembers,
    );
    if (!access.enabled) {
      return interaction.reply({
        content: "❌ Der `/warn` Command ist auf diesem Server deaktiviert.",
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
    const reason = interaction.options.getString("grund");
    let targetMember;
    try {
      targetMember = await fetchGuildMemberForModeration(interaction.guild, target.id);
    } catch (error) {
      console.error(`[Moderation] Zielrollen für Warnung konnten nicht geprüft werden (${target.id}):`, error);
      return interaction.reply({
        content: "Die Rollen des Nutzers konnten nicht geprüft werden. Es wurde keine Verwarnung gespeichert.",
        ephemeral: true,
      });
    }
    if (isModerationTargetBlacklisted(targetMember, access.blacklistedRoleIds)) {
      return interaction.reply({ content: BLACKLISTED_TARGET_ERROR, ephemeral: true });
    }

    const embed = new EmbedBuilder()
      .setTitle("⚠️ Verwarnung")
      .setDescription(
        `**Nutzer:** ${target.tag}\n**Grund:** ${reason}\n**Moderator:** ${interaction.user.tag}`,
      )
      .setColor("#FFAA00")
      .setTimestamp();

    const warningResult = await storeWarning({
      guildId,
      userId: target.id,
      moderatorId: interaction.user.id,
      reason,
    });
    void recordModerationActivity({
      guildId,
      moderatorId: interaction.user.id,
      targetId: target.id,
      action: "warn",
      reason,
    });

    if (warningResult.escalation) {
      try {
        const actionMessage = await applyAutomaticWarningAction(
          interaction,
          target,
          warningResult.escalation,
          reason,
        );
        embed.addFields({ name: "Automatische Strafe", value: actionMessage });
      } catch (error) {
        console.error(
          `[Moderation] Automatische Strafe für ${target.id} auf ${guildId} fehlgeschlagen:`,
          error,
        );
        embed.addFields({
          name: "Automatische Strafe fehlgeschlagen",
          value: "Die Verwarnung wurde gespeichert, aber die Strafe konnte nicht ausgeführt werden. Prüfe Bot-Rechte und Rollenhierarchie.",
        });
      }
    }
    await interaction.reply({ embeds: [embed] });
  },
};
