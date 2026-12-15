const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require("discord.js");

const ticketTopicPattern = /^wolf-ticket:open:(\d{17,20}):(\d{17,20})(?::(\d{17,20}|0))?(?::([a-zA-Z0-9-]{1,64}|0))?$/;

module.exports = {
  data: new SlashCommandBuilder()
    .setName("add")
    .setDescription("Fügt ein Mitglied zu diesem Ticket hinzu")
    .addUserOption((option) => option
      .setName("mitglied")
      .setDescription("Mitglied, das Zugriff auf das Ticket erhalten soll")
      .setRequired(true))
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    const channel = interaction.channel;
    const match = channel?.topic?.match(ticketTopicPattern);
    if (!interaction.inGuild() || channel?.type !== ChannelType.GuildText || !match) {
      return interaction.reply({
        content: "`/add` funktioniert nur in einem offenen Ticket-Kanal.",
        ephemeral: true,
      });
    }

    const [, ownerId, supportRoleId] = match;
    const isOwner = interaction.user.id === ownerId;
    const isSupport = supportRoleId !== "0" && interaction.member?.roles?.cache?.has(supportRoleId);
    const canManage = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
    if (!isOwner && !isSupport && !canManage) {
      return interaction.reply({
        content: "Nur der Ticket-Ersteller, das Support-Team oder Mitglieder mit Kanalverwaltung dürfen Personen hinzufügen.",
        ephemeral: true,
      });
    }

    const user = interaction.options.getUser("mitglied", true);
    if (user.id === interaction.client.user.id) {
      return interaction.reply({ content: "Der Bot hat bereits Zugriff auf das Ticket.", ephemeral: true });
    }

    let member;
    try {
      member = await interaction.guild.members.fetch(user.id);
    } catch {
      return interaction.reply({ content: "Dieses Mitglied ist nicht mehr auf dem Server.", ephemeral: true });
    }

    if (channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel)) {
      return interaction.reply({ content: `${member} kann dieses Ticket bereits sehen.`, ephemeral: true });
    }

    try {
      await channel.permissionOverwrites.edit(member, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
      }, `Zum Ticket hinzugefügt von ${interaction.user.tag}`);
      await channel.send({
        content: `${member} wurde von ${interaction.user} zum Ticket hinzugefügt.`,
        allowedMentions: { users: [member.id], repliedUser: false },
      });
      return interaction.reply({ content: `${member.user.tag} wurde zum Ticket hinzugefügt.`, ephemeral: true });
    } catch (error) {
      console.error(`[Ticket] Mitglied ${user.id} konnte nicht zu ${channel.id} hinzugefügt werden:`, error);
      return interaction.reply({
        content: "Das Mitglied konnte nicht hinzugefügt werden. Prüfe, ob der Bot die Berechtigung „Kanäle verwalten“ hat.",
        ephemeral: true,
      });
    }
  },
};
