const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { getGuildSettings, isCommandEnabled, recordModerationActivity } = require("../utils/api");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("report")
    .setDescription("Meldet einen Nutzer an das Moderationsteam")
    .addUserOption((option) =>
      option
        .setName("user")
        .setDescription("Der Nutzer, den du melden möchtest")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("grund")
        .setDescription("Warum möchtest du diesen Nutzer melden?")
        .setMaxLength(500)
        .setRequired(true),
    ),

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: "Der `/report`-Befehl kann nur auf einem Server verwendet werden.",
        ephemeral: true,
      });
    }

    await interaction.deferReply({ ephemeral: true });

    const enabled = await isCommandEnabled(interaction.guild.id, "report");
    if (!enabled) {
      return interaction.editReply({
        content: "Das Meldesystem ist auf diesem Server deaktiviert.",
      });
    }

    const settings = await getGuildSettings(interaction.guild.id);
    if (!settings.reportChannelId) {
      return interaction.editReply({
        content: "Das Meldesystem wurde noch nicht eingerichtet. Bitte wende dich an die Server-Administration.",
      });
    }

    const channel = await interaction.guild.channels.fetch(settings.reportChannelId);
    if (!channel?.isTextBased()) {
      return interaction.editReply({
        content: "Der konfigurierte Meldungskanal ist nicht verfügbar. Bitte informiere die Server-Administration.",
      });
    }

    const target = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("grund", true).trim();
    if (!reason) {
      return interaction.editReply({
        content: "Bitte gib einen Grund für die Meldung an.",
      });
    }

    const report = new EmbedBuilder()
      .setColor("#e4b84b")
      .setTitle("Neue Nutzermeldung")
      .setDescription(reason)
      .addFields(
        {
          name: "Gemeldeter Nutzer",
          value: `${target.username} (<@${target.id}>)\n\`${target.id}\``,
          inline: true,
        },
        {
          name: "Gemeldet von",
          value: `${interaction.user.username} (<@${interaction.user.id}>)\n\`${interaction.user.id}\``,
          inline: true,
        },
      )
      .setTimestamp();

    await channel.send({
      embeds: [report],
      allowedMentions: { parse: [] },
    });
    await recordModerationActivity({
      guildId: interaction.guild.id,
      moderatorId: interaction.user.id,
      targetId: target.id,
      action: "report",
      reason,
    });

    return interaction.editReply({
      content: "Deine Meldung wurde an das Moderationsteam weitergeleitet.",
    });
  },
};
