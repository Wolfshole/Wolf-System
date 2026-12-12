const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  AttachmentBuilder,
  PermissionFlagsBits,
} = require("discord.js");
const { getGuildSettings } = require("./api");

const ticketCreationLocks = new Set();
const MAX_TRANSCRIPT_MESSAGES = 1000;
const MAX_TRANSCRIPT_BYTES = 8 * 1024 * 1024;
const ticketPermissions = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function safeAttachmentUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function renderTranscriptHtml(channelName, messages, truncationNotice = "") {
  const messageHtml = messages.map((message) => {
    const authorName = message.member?.displayName || message.author?.username || "Unbekannt";
    const authorId = message.author?.id || message.webhookId || "";
    const timestamp = new Date(message.createdTimestamp).toISOString();
    const content = escapeHtml(message.content || "");
    const attachments = [...(message.attachments?.values() || [])]
      .map((attachment) => {
        const url = safeAttachmentUrl(attachment.url);
        if (!url) return "";
        return `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(attachment.name || "Datei")}</a></li>`;
      })
      .filter(Boolean)
      .join("");
    const embeds = (message.embeds || []).map((embed) => {
      const fields = (embed.fields || []).map((field) =>
        `<p><strong>${escapeHtml(field.name)}</strong><br>${escapeHtml(field.value)}</p>`,
      ).join("");
      const details = [embed.title, embed.description]
        .filter(Boolean)
        .map((value) => `<p>${escapeHtml(value)}</p>`)
        .join("");
      return details || fields
        ? `<div class="embed">${details}${fields}</div>`
        : "";
    }).join("");

    return `<article><header><strong>${escapeHtml(authorName)}</strong>${authorId ? ` <code>${escapeHtml(authorId)}</code>` : ""}<time datetime="${escapeHtml(timestamp)}">${escapeHtml(timestamp)}</time></header>${content ? `<pre>${content}</pre>` : ""}${attachments ? `<ul>${attachments}</ul>` : ""}${embeds}</article>`;
  }).join("\n");
  const notice = truncationNotice
    ? `<p class="notice">${escapeHtml(truncationNotice)}</p>`
    : "";

  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Ticket-Transcript: ${escapeHtml(channelName)}</title>
  <style>
    body{margin:0;padding:24px;color:#e8e8ed;background:#111217;font:14px/1.6 system-ui,sans-serif}
    main{max-width:900px;margin:0 auto}
    h1{font-size:22px}
    article{margin:12px 0;padding:14px;border:1px solid #30313b;border-radius:8px;background:#191a22}
    header{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;color:#b9b8c5}
    time{margin-left:auto;font-size:12px}
    pre{margin:10px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}
    code{font-size:12px}
    a{color:#b69aff}
    .embed{margin-top:10px;padding:8px 12px;border-left:3px solid #8e73d8;background:#14151b}
    .notice{padding:10px;border:1px solid #806328;border-radius:6px;background:#292116;color:#f0d48e}
  </style>
</head>
<body>
  <main>
    <h1>Ticket-Transcript: ${escapeHtml(channelName)}</h1>
    ${notice}
    ${messageHtml || "<p>Keine Nachrichten im Ticket.</p>"}
  </main>
</body>
</html>`;
}

async function fetchTicketHistory(channel) {
  const messages = [];
  let before;

  while (messages.length < MAX_TRANSCRIPT_MESSAGES) {
    const limit = Math.min(100, MAX_TRANSCRIPT_MESSAGES - messages.length);
    const page = await channel.messages.fetch({
      limit,
      ...(before ? { before } : {}),
    });
    const pageMessages = [...page.values()];
    if (pageMessages.length === 0) break;
    messages.push(...pageMessages);
    before = pageMessages[pageMessages.length - 1].id;
    if (pageMessages.length < limit) break;
  }

  let hasOlderMessages = false;
  if (messages.length === MAX_TRANSCRIPT_MESSAGES) {
    const olderMessages = await channel.messages.fetch({ limit: 1, before });
    hasOlderMessages = olderMessages.size > 0;
  }

  messages.sort((left, right) => left.createdTimestamp - right.createdTimestamp);
  return { messages, hasOlderMessages };
}

function createTranscriptBuffer(channelName, messages, hasOlderMessages) {
  const historyNotice = hasOlderMessages
    ? `Nur die letzten ${MAX_TRANSCRIPT_MESSAGES} Nachrichten sind enthalten; ältere Nachrichten wurden ausgelassen.`
    : "";
  let buffer = Buffer.from(
    renderTranscriptHtml(channelName, messages, historyNotice),
    "utf8",
  );
  if (buffer.byteLength <= MAX_TRANSCRIPT_BYTES) {
    return { buffer, truncated: hasOlderMessages };
  }

  const sizeNotice = "Ältere Nachrichten wurden ausgelassen, damit das Transcript die Discord-Dateigröße nicht überschreitet.";
  let low = 1;
  let high = messages.length;
  let startIndex = messages.length;
  while (low <= high) {
    const candidateIndex = Math.floor((low + high) / 2);
    const candidate = Buffer.from(
      renderTranscriptHtml(channelName, messages.slice(candidateIndex), sizeNotice),
      "utf8",
    );
    if (candidate.byteLength <= MAX_TRANSCRIPT_BYTES) {
      startIndex = candidateIndex;
      high = candidateIndex - 1;
    } else {
      low = candidateIndex + 1;
    }
  }

  buffer = Buffer.from(
    renderTranscriptHtml(channelName, messages.slice(startIndex), sizeNotice),
    "utf8",
  );
  return { buffer, truncated: true };
}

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
    if (!ticketConfig.transcriptChannelId) {
      await interaction.editReply("Das Transcript-Archiv ist noch nicht eingerichtet. Bitte den Serveradmin, im Ticket-Dashboard einen Archivkanal auszuwählen.");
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
    let transcriptChannel;
    try {
      transcriptChannel = await guild.channels.fetch(ticketConfig.transcriptChannelId);
    } catch (error) {
      console.error("[Ticket] Transcript-Archivkanal konnte nicht geladen werden:", error);
    }
    if (
      !transcriptChannel ||
      (transcriptChannel.type !== ChannelType.GuildText &&
        transcriptChannel.type !== ChannelType.GuildAnnouncement)
    ) {
      await interaction.editReply("Der Transcript-Archivkanal ist ungültig. Bitte den Serveradmin, ihn im Ticket-Dashboard zu aktualisieren.");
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
      topic: `wolf-ticket:open:${interaction.user.id}:${supportRole.id}:${transcriptChannel.id}`,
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

async function closeTicket(interaction) {
  await interaction.deferReply({ ephemeral: true });

  const channel = interaction.channel;
  const match = channel?.topic?.match(/^wolf-ticket:open:(\d{17,20}):(\d{17,20})(?::(\d{17,20}))?$/);
  if (!match) {
    await interaction.editReply("Dieser Kanal ist kein offenes Wolf-Ticket.");
    return;
  }

  const [, ownerId, supportRoleId, savedTranscriptChannelId] = match;
  let transcriptChannelId = savedTranscriptChannelId;
  if (!transcriptChannelId) {
    try {
      const settings = await getGuildSettings(interaction.guild.id);
      transcriptChannelId = settings.tickets.transcriptChannelId;
    } catch (error) {
      console.error("[Ticket] Transcript-Archiv-Einstellungen konnten nicht geladen werden:", error);
      await interaction.editReply("Die Archiv-Einstellungen konnten nicht geladen werden. Das Ticket blieb offen; bitte versuche es erneut.");
      return;
    }
  }
  if (!transcriptChannelId) {
    await interaction.editReply("Es ist kein Transcript-Archivkanal eingerichtet. Bitte den Serveradmin, einen Kanal im Ticket-Dashboard auszuwählen. Das Ticket blieb offen.");
    return;
  }
  const memberRoles = interaction.member?.roles;
  const hasSupportRole = Array.isArray(memberRoles)
    ? memberRoles.includes(supportRoleId)
    : Boolean(memberRoles?.cache?.has(supportRoleId));
  const canManage = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
  if (interaction.user.id !== ownerId && !hasSupportRole && !canManage) {
    await interaction.editReply("Nur der Ticket-Ersteller oder das Support-Team kann dieses Ticket schließen.");
    return;
  }

  let transcript;
  try {
    const history = await fetchTicketHistory(channel);
    transcript = createTranscriptBuffer(channel.name, history.messages, history.hasOlderMessages);
  } catch (error) {
    console.error("[Ticket] Transcript konnte nicht erstellt werden:", error);
    await interaction.editReply("Das Transcript konnte nicht erstellt werden. Das Ticket blieb offen; bitte prüfe die Bot-Berechtigungen.");
    return;
  }

  const transcriptName = `ticket-${channel.id}-transcript.html`;
  let archiveChannel;
  try {
    archiveChannel = await interaction.guild.channels.fetch(transcriptChannelId);
  } catch (error) {
    console.error("[Ticket] Transcript-Archivkanal konnte nicht geladen werden:", error);
  }
  if (
    !archiveChannel ||
    archiveChannel.id === channel.id ||
    (archiveChannel.type !== ChannelType.GuildText &&
      archiveChannel.type !== ChannelType.GuildAnnouncement)
  ) {
    await interaction.editReply("Der konfigurierte Transcript-Archivkanal ist ungültig. Bitte den Serveradmin, ihn im Ticket-Dashboard zu aktualisieren. Das Ticket blieb offen.");
    return;
  }

  try {
    await archiveChannel.send({
      content: `HTML-Transcript für #${channel.name} (Ticket-ID: ${channel.id}).`,
      files: [new AttachmentBuilder(transcript.buffer, { name: transcriptName })],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error("[Ticket] Transcript konnte nicht im Archivkanal gespeichert werden:", error);
    await interaction.editReply("Das Transcript konnte nicht im Archivkanal gespeichert werden. Das Ticket blieb offen; prüfe, ob Wolf dort Nachrichten und Dateien senden darf.");
    return;
  }

  let transcriptSentToRequester = true;
  try {
    await interaction.user.send({
      content: "Hier ist das HTML-Transcript deines geschlossenen Tickets.",
      files: [new AttachmentBuilder(transcript.buffer, { name: transcriptName })],
    });
  } catch (error) {
    transcriptSentToRequester = false;
    console.warn(`[Ticket] Transcript-DM konnte nicht zugestellt werden (${ownerId}):`, error.message);
  }

  try {
    await channel.delete("Ticket geschlossen; Transcript im Archivkanal gespeichert");
  } catch (error) {
    console.error("[Ticket] Archiviertes Ticket konnte nicht gelöscht werden:", error);
    try {
      await channel.permissionOverwrites.edit(ownerId, {
        ViewChannel: false,
        SendMessages: false,
        ReadMessageHistory: false,
        AttachFiles: false,
        AddReactions: false,
      });
      await channel.permissionOverwrites.edit(supportRoleId, {
        ViewChannel: true,
        SendMessages: false,
        ReadMessageHistory: true,
        AttachFiles: false,
        AddReactions: false,
      });
      await channel.setTopic(`wolf-ticket:closed:${ownerId}:${supportRoleId}`);
      await channel.setName(`geschlossen-${channel.name}`.slice(0, 100));
      await interaction.message.edit({ components: [] });
    } catch (closeError) {
      console.error("[Ticket] Archiviertes Ticket konnte nach fehlgeschlagener Löschung nicht gesperrt werden:", closeError);
      await interaction.editReply("Das Transcript wurde archiviert, aber der Ticketkanal konnte weder gelöscht noch gesperrt werden. Bitte prüfe Wolfs Kanalberechtigungen.");
      return;
    }
    const deliveryStatus = transcriptSentToRequester
      ? "Das Transcript wurde dir zusätzlich per DM gesendet."
      : "Die DM-Zustellung ist fehlgeschlagen; die Team-Kopie liegt im Archivkanal.";
    await interaction.editReply(`Das Transcript wurde archiviert. Der Ticketkanal konnte nicht gelöscht werden und wurde geschlossen. ${deliveryStatus}`);
    return;
  }

  const deliveryStatus = transcriptSentToRequester
    ? "Das Transcript wurde dir zusätzlich per DM gesendet."
    : "Die DM-Zustellung ist fehlgeschlagen; die Team-Kopie liegt im Archivkanal.";
  const truncationStatus = transcript.truncated
    ? " Das Transcript wurde wegen der Nachrichten- oder Dateigrößenbegrenzung gekürzt."
    : "";
  await interaction.editReply(`Das Ticket wurde archiviert und der Kanal gelöscht. ${deliveryStatus}${truncationStatus}`);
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
    await closeTicket(interaction);
  }
}

module.exports = {
  handleTicketButton,
  createTranscriptBuffer,
  fetchTicketHistory,
  renderTranscriptHtml,
};
