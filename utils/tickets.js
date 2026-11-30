const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
} = require("discord.js");
const { getGuildSettings } = require("./api");

const ticketCreationLocks = new Set();
const ticketPermissions = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
];

async function createTicket(interaction, panelId) {
  await interaction.deferReply({ ephemeral: true });

  const guild = interaction.guild;
  const lockKey = `${guild.id}:${interaction.user.id}`;
  if (ticketCreationLocks.has(lockKey)) {
    await interaction.editReply("Dein Ticket wird bereits erstellt.");
    return;
  }

  ticketCreationLocks.add(lockKey);
  try {
    const settings = await getGuildSettings(guild.id);
    const ticketConfig = settings.tickets;
    if (ticketConfig?.enabled === false) {
      await interaction.editReply("Das Ticket-System ist aktuell deaktiviert.");
      return;
    }

    const ticketPanels = Array.isArray(ticketConfig?.panels) ? ticketConfig.panels : [];
    const ticketSettings = panelId
      ? ticketPanels.find((panel) => panel.panel_id === panelId)
      : ticketPanels[0] || ticketConfig;
    if (
      !ticketSettings?.category_id ||
      !ticketSettings.support_role_id ||
      !ticketSettings.panel_channel_id
    ) {
      await interaction.editReply("Das Ticket-System ist noch nicht vollständig eingerichtet.");
      return;
    }

    const existing = guild.channels.cache.find((channel) =>
      channel.type === ChannelType.GuildText &&
      channel.topic?.startsWith(`wolf-ticket:open:${interaction.user.id}:`),
    );
    if (existing) {
      await interaction.editReply(`Du hast bereits ein offenes Ticket: ${existing}`);
      return;
    }

    const category = guild.channels.cache.get(ticketSettings.category_id);
    const supportRole = guild.roles.cache.get(ticketSettings.support_role_id);
    if (!category || category.type !== ChannelType.GuildCategory || !supportRole) {
      await interaction.editReply("Die Ticket-Kategorie oder Support-Rolle existiert nicht mehr. Bitte den Serveradmin um eine Aktualisierung.");
      return;
    }

    const username = interaction.user.username
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .replace(/-+/g, "-")
      .slice(0, 80) || "mitglied";
    const channel = await guild.channels.create({
      name: `ticket-${username}`,
      type: ChannelType.GuildText,
      parent: category.id,
      topic: `wolf-ticket:open:${interaction.user.id}:${supportRole.id}`,
      permissionOverwrites: [
        {
          id: guild.id,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          id: interaction.user.id,
          allow: ticketPermissions,
        },
        {
          id: supportRole.id,
          allow: ticketPermissions,
        },
        {
          id: interaction.client.user.id,
          allow: [
            ...ticketPermissions,
            PermissionFlagsBits.ManageChannels,
          ],
        },
      ],
    });

    try {
      const closeButton = new ButtonBuilder()
        .setCustomId("wolf-ticket:close")
        .setLabel("Ticket schließen")
        .setStyle(ButtonStyle.Danger);
      await channel.send({
        content: `<@${interaction.user.id}> <@&${supportRole.id}>\nBitte beschreibe dein Anliegen. Das Team antwortet hier.`,
        allowedMentions: { users: [interaction.user.id], roles: [supportRole.id] },
        components: [new ActionRowBuilder().addComponents(closeButton)],
      });
    } catch (error) {
      try {
        await channel.delete("Ticket konnte nicht eingerichtet werden");
      } catch (cleanupError) {
        console.error("[Ticket] Unvollständiger Ticket-Kanal konnte nicht entfernt werden:", cleanupError);
      }
      throw error;
    }

    await interaction.editReply(`Dein privates Ticket wurde erstellt: ${channel}`);
  } finally {
    ticketCreationLocks.delete(lockKey);
  }
}

async function archiveTicket(interaction) {
  await interaction.deferReply({ ephemeral: true });

  const channel = interaction.channel;
  const match = channel?.topic?.match(/^wolf-ticket:open:(\d{17,20}):(\d{17,20})$/);
  if (!match) {
    await interaction.editReply("Dieser Kanal ist kein offenes Wolf-Ticket.");
    return;
  }

  const [, ownerId, supportRoleId] = match;
  const memberRoles = interaction.member?.roles;
  const hasSupportRole = Array.isArray(memberRoles)
    ? memberRoles.includes(supportRoleId)
    : Boolean(memberRoles?.cache?.has(supportRoleId));
  const canManage = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
  if (interaction.user.id !== ownerId && !hasSupportRole && !canManage) {
    await interaction.editReply("Nur der Ticket-Ersteller oder das Support-Team kann dieses Ticket schließen.");
    return;
  }

  await channel.permissionOverwrites.edit(ownerId, {
    SendMessages: false,
    AttachFiles: false,
    AddReactions: false,
  });
  await channel.permissionOverwrites.edit(supportRoleId, {
    SendMessages: false,
    AttachFiles: false,
    AddReactions: false,
  });
  await channel.setTopic(`wolf-ticket:closed:${ownerId}:${supportRoleId}`);
  await channel.setName(`archiviert-${channel.name}`.slice(0, 100));
  await interaction.message.edit({ components: [] });
  await interaction.editReply("Das Ticket wurde archiviert und für neue Nachrichten gesperrt.");
}

async function handleTicketButton(interaction) {
  if (
    interaction.customId === "wolf-ticket:create" ||
    interaction.customId.startsWith("wolf-ticket:create:")
  ) {
    const panelId = interaction.customId.startsWith("wolf-ticket:create:")
      ? interaction.customId.slice("wolf-ticket:create:".length)
      : null;
    await createTicket(interaction, panelId);
  } else if (interaction.customId === "wolf-ticket:close") {
    await archiveTicket(interaction);
  }
}

module.exports = { handleTicketButton };
