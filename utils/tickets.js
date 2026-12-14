const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionFlagsBits,
} = require("discord.js");
const { getGuildSettings, storeTicketTranscript, submitTicketRating } = require("./api");

const ticketCreationLocks = new Set();
const MAX_TRANSCRIPT_MESSAGES = 1000;
const MAX_TRANSCRIPT_BYTES = 4 * 1024 * 1024;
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

function renderTranscriptHtml(channelName, messages, truncationNotice = "", closedReason = "") {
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
  const reason = closedReason
    ? `<section class="reason"><strong>Schließungsgrund</strong><p>${escapeHtml(closedReason)}</p></section>`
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
    .reason{margin:12px 0;padding:14px;border:1px solid #4d4268;border-radius:8px;background:#201d29}
    .reason p{margin:6px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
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
    ${reason}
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

function createTranscriptBuffer(channelName, messages, hasOlderMessages, closedReason = "") {
  const historyNotice = hasOlderMessages
    ? `Nur die letzten ${MAX_TRANSCRIPT_MESSAGES} Nachrichten sind enthalten; ältere Nachrichten wurden ausgelassen.`
    : "";
  let buffer = Buffer.from(
    renderTranscriptHtml(channelName, messages, historyNotice, closedReason),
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
      renderTranscriptHtml(channelName, messages.slice(candidateIndex), sizeNotice, closedReason),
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
    renderTranscriptHtml(channelName, messages.slice(startIndex), sizeNotice, closedReason),
    "utf8",
  );
  return { buffer, truncated: true };
}

async function createTicket(interaction, panelId, selectedCategoryId = null, answers = []) {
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
    let panelRuntimeSettings = {};
    try { panelRuntimeSettings = ticketSettings?.settings || JSON.parse(ticketSettings?.settings_json || "{}"); } catch { panelRuntimeSettings = {}; }
    const configuredCategories = Array.isArray(panelRuntimeSettings.categories) ? panelRuntimeSettings.categories : [];
    const selectedCategory = configuredCategories.find((category) => category.id === selectedCategoryId);
    const categoryChannelId = selectedCategory?.discordCategoryId || ticketSettings?.category_id;
    const supportRoleId = selectedCategory?.supportRoleId || ticketSettings?.support_role_id;
    if (
      !categoryChannelId ||
      !supportRoleId ||
      !ticketSettings.panel_channel_id
    ) {
      await interaction.editReply("Das Ticket-System ist noch nicht vollständig eingerichtet.");
      return;
    }
    if (configuredCategories.length && !selectedCategory) {
      await interaction.editReply("Bitte wähle eine gültige Ticket-Kategorie aus.");
      return;
    }
    const transcriptsEnabled = ticketConfig.transcriptsEnabled !== false;
    if (transcriptsEnabled && !ticketConfig.transcriptChannelId) {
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

    const category = guild.channels.cache.get(categoryChannelId);
    const supportRole = guild.roles.cache.get(supportRoleId);
    if (!category || category.type !== ChannelType.GuildCategory || !supportRole) {
      await interaction.editReply("Die Ticket-Kategorie oder Support-Rolle existiert nicht mehr. Bitte den Serveradmin um eine Aktualisierung.");
      return;
    }
    let transcriptChannel = null;
    if (transcriptsEnabled) {
      try {
        transcriptChannel = await guild.channels.fetch(ticketConfig.transcriptChannelId);
      } catch (error) {
        console.error("[Ticket] Transcript-Archivkanal konnte nicht geladen werden:", error);
      }
      if (
        !transcriptChannel ||
        (transcriptChannel.type !== ChannelType.GuildText && transcriptChannel.type !== ChannelType.GuildAnnouncement)
      ) {
        await interaction.editReply("Der Transcript-Archivkanal ist ungültig. Bitte den Serveradmin, ihn im Ticket-Dashboard zu aktualisieren.");
        return;
      }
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
      topic: `wolf-ticket:open:${interaction.user.id}:${supportRole.id}:${transcriptChannel?.id || "0"}:${panelId || "0"}`,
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
      const shouldTagTeam = selectedCategory ? panelRuntimeSettings.tagTeam !== false : true;
      const mention = shouldTagTeam ? ` <@&${supportRole.id}>` : "";
      const answersText = answers.map(({ question, answer }) => `**${question}**\n${answer}`).join("\n\n");
      const welcomeMessage = selectedCategory
        ? (panelRuntimeSettings.ticketWelcomeMessage || "Bitte beschreibe dein Anliegen. Das Team antwortet hier.")
        : "Bitte beschreibe dein Anliegen. Das Team antwortet hier.";
      await channel.send({
        content: `<@${interaction.user.id}>${mention}\n${selectedCategory?.description ? `**${selectedCategory.description}**\n` : ""}${welcomeMessage}${answersText ? `\n\n${answersText}` : ""}`,
        allowedMentions: { users: [interaction.user.id], roles: shouldTagTeam ? [supportRole.id] : [] },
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

async function handleTicketCategorySelect(interaction) {
  const panelId = interaction.customId.slice("wolf-ticket:category:".length);
  const categoryId = interaction.values?.[0];
  const settings = await getGuildSettings(interaction.guildId);
  const panel = settings.tickets.panels?.find((item) => item.panel_id === panelId);
  let panelSettings = {};
  try { panelSettings = panel?.settings || JSON.parse(panel?.settings_json || "{}"); } catch { panelSettings = {}; }
  const category = panelSettings.categories?.find((item) => item.id === categoryId);
  if (!panel || !category) {
    await interaction.reply({ content: "Diese Ticket-Kategorie ist nicht mehr verfügbar.", ephemeral: true });
    return;
  }
  const questions = Array.isArray(category.questions) ? category.questions.slice(0, 5) : [];
  if (!questions.length) {
    await createTicket(interaction, panelId, categoryId);
    return;
  }
  const modal = new ModalBuilder()
    .setCustomId(`wolf-ticket:category-submit:${panelId}:${categoryId}`)
    .setTitle(`Ticket: ${category.name}`.slice(0, 45));
  modal.addComponents(...questions.map((question, index) => {
    const field = new TextInputBuilder()
      .setCustomId(`answer-${index}`)
      .setLabel(String(question).slice(0, 45))
      .setStyle(TextInputStyle.Paragraph)
      .setMaxLength(1000)
      .setRequired(true);
    return new ActionRowBuilder().addComponents(field);
  }));
  await interaction.showModal(modal);
}

async function handleTicketCategorySubmit(interaction) {
  const match = interaction.customId.match(/^wolf-ticket:category-submit:([a-zA-Z0-9-]{1,64}):([a-zA-Z0-9-]{1,64})$/);
  if (!match) {
    await interaction.reply({ content: "Diese Ticket-Anfrage ist ungültig.", ephemeral: true });
    return;
  }
  const [, panelId, categoryId] = match;
  const settings = await getGuildSettings(interaction.guildId);
  const panel = settings.tickets.panels?.find((item) => item.panel_id === panelId);
  let panelSettings = {};
  try { panelSettings = panel?.settings || JSON.parse(panel?.settings_json || "{}"); } catch { panelSettings = {}; }
  const category = panelSettings.categories?.find((item) => item.id === categoryId);
  if (!category) {
    await interaction.reply({ content: "Diese Ticket-Kategorie ist nicht mehr verfügbar.", ephemeral: true });
    return;
  }
  const answers = (category.questions || []).slice(0, 5).map((question, index) => ({
    question,
    answer: interaction.fields.getTextInputValue(`answer-${index}`),
  }));
  await createTicket(interaction, panelId, categoryId, answers);
}

async function showCloseReasonModal(interaction) {
  const reason = new TextInputBuilder()
    .setCustomId("close-reason")
    .setLabel("Warum wird das Ticket geschlossen?")
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(1)
    .setMaxLength(1000)
    .setRequired(true);
  const modal = new ModalBuilder()
    .setCustomId(`wolf-ticket:close:${interaction.channelId}`)
    .setTitle("Ticket schließen")
    .addComponents(new ActionRowBuilder().addComponents(reason));
  await interaction.showModal(modal);
}

function createTranscriptMessage(channel, interaction, reason, transcriptId, ratingConfig = null) {
  const transcriptBaseUrl = (process.env.API_URL || process.env.DASHBOARD_URL || "http://localhost:4321")
    .replace(/\/+$/, "");
  const transcriptUrl = `${transcriptBaseUrl}/transcripts/${transcriptId}`;
  const embed = new EmbedBuilder()
    .setColor(0x8e73d8)
    .setTitle("Ticket geschlossen")
    .addFields(
      { name: "Ticket", value: `#${channel.name}`, inline: true },
      { name: "Geschlossen von", value: interaction.user.toString(), inline: true },
      { name: "Grund", value: reason.slice(0, 1024) },
    )
    .setTimestamp();
  if (ratingConfig?.enabled) embed.setDescription(ratingConfig.ratingQuestion);
  const button = new ButtonBuilder()
    .setLabel("View Transcript")
    .setStyle(ButtonStyle.Link)
    .setURL(transcriptUrl);
  const components = [new ActionRowBuilder().addComponents(button)];
  if (ratingConfig?.enabled) {
    const ratingButtons = [1, 2, 3, 4, 5].map((rating) => new ButtonBuilder()
      .setCustomId(`wolf-ticket:rate:${transcriptId}:${rating}`)
      .setLabel(`${rating} ⭐`)
      .setStyle(ButtonStyle.Secondary));
    components.push(new ActionRowBuilder().addComponents(ratingButtons));
  }
  return {
    embeds: [embed],
    components,
    allowedMentions: { users: [interaction.user.id] },
  };
}

async function closeTicket(interaction) {
  await interaction.deferReply({ ephemeral: true });

  const channel = interaction.channel;
  const match = channel?.topic?.match(/^wolf-ticket:open:(\d{17,20}):(\d{17,20})(?::(\d{17,20}|0))?(?::([a-zA-Z0-9-]{1,64}|0))?$/);
  if (!match) {
    await interaction.editReply("Dieser Kanal ist kein offenes Wolf-Ticket.");
    return;
  }

  const [, ownerId, supportRoleId, savedTranscriptChannelId] = match;
  let settings;
  try {
    settings = await getGuildSettings(interaction.guild.id);
  } catch (error) {
    console.error("[Ticket] Ticket-Einstellungen konnten nicht geladen werden:", error);
    await interaction.editReply("Die Ticket-Einstellungen konnten nicht geladen werden. Das Ticket blieb offen; bitte versuche es erneut.");
    return;
  }
  const transcriptsEnabled = settings.tickets.transcriptsEnabled !== false;
  const transcriptChannelId = savedTranscriptChannelId && savedTranscriptChannelId !== "0"
    ? savedTranscriptChannelId
    : settings.tickets.transcriptChannelId;
  if (transcriptsEnabled && !transcriptChannelId) {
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
  const closeReason = interaction.fields.getTextInputValue("close-reason").trim();
  if (!closeReason) {
    await interaction.editReply("Bitte gib einen Grund für das Schließen des Tickets an.");
    return;
  }

  let transcript = null;
  let transcriptSentToRequester = false;
  if (transcriptsEnabled) {
    try {
      const history = await fetchTicketHistory(channel);
      transcript = createTranscriptBuffer(channel.name, history.messages, history.hasOlderMessages, closeReason);
    } catch (error) {
      console.error("[Ticket] Transcript konnte nicht erstellt werden:", error);
      await interaction.editReply("Das Transcript konnte nicht erstellt werden. Das Ticket blieb offen; bitte prüfe die Bot-Berechtigungen.");
      return;
    }

    let archiveChannel;
    try {
      archiveChannel = await interaction.guild.channels.fetch(transcriptChannelId);
    } catch (error) {
      console.error("[Ticket] Transcript-Archivkanal konnte nicht geladen werden:", error);
    }
    if (
      !archiveChannel || archiveChannel.id === channel.id ||
      (archiveChannel.type !== ChannelType.GuildText && archiveChannel.type !== ChannelType.GuildAnnouncement)
    ) {
      await interaction.editReply("Der konfigurierte Transcript-Archivkanal ist ungültig. Bitte den Serveradmin, ihn im Ticket-Dashboard zu aktualisieren. Das Ticket blieb offen.");
      return;
    }

    let transcriptId;
    try {
      transcriptId = await storeTicketTranscript({
        guildId: interaction.guild.id, channelId: channel.id, requesterId: ownerId,
        ticketName: channel.name, closedReason: closeReason, html: transcript.buffer.toString("utf8"),
      });
    } catch (error) {
      console.error("[Ticket] Transcript konnte nicht auf dem Dashboard gespeichert werden:", error);
      await interaction.editReply("Das Transcript konnte nicht auf der Transcript-Seite gespeichert werden. Das Ticket blieb offen; bitte versuche es erneut.");
      return;
    }

    try {
      await archiveChannel.send({ ...createTranscriptMessage(channel, interaction, closeReason, transcriptId) });
    } catch (error) {
      console.error("[Ticket] Transcript-Embed konnte nicht im Archivkanal gesendet werden:", error);
      await interaction.editReply("Das Transcript wurde gespeichert, aber die Archivnachricht konnte nicht gesendet werden. Das Ticket blieb offen.");
      return;
    }

    transcriptSentToRequester = true;
    try {
      await interaction.user.send(createTranscriptMessage(
        channel, interaction, closeReason, transcriptId,
        settings.tickets.ratingEnabled ? settings.tickets : null,
      ));
    } catch (error) {
      transcriptSentToRequester = false;
      console.warn(`[Ticket] Transcript-DM konnte nicht zugestellt werden (${ownerId}):`, error.message);
    }
  }

  try {
    await channel.delete(`Ticket geschlossen: ${closeReason}`);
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
      if (interaction.message) await interaction.message.edit({ components: [] });
    } catch (closeError) {
      console.error("[Ticket] Archiviertes Ticket konnte nach fehlgeschlagener Löschung nicht gesperrt werden:", closeError);
      await interaction.editReply("Das Transcript wurde archiviert, aber der Ticketkanal konnte weder gelöscht noch gesperrt werden. Bitte prüfe Wolfs Kanalberechtigungen.");
      return;
    }
    if (transcriptsEnabled) {
      const deliveryStatus = transcriptSentToRequester
        ? "Der Transcript-Link wurde dir zusätzlich per DM gesendet."
        : "Die DM-Zustellung ist fehlgeschlagen; der Transcript-Link liegt im Archivkanal.";
      await interaction.editReply(`Das Transcript wurde archiviert. Der Ticketkanal konnte nicht gelöscht werden und wurde geschlossen. ${deliveryStatus}`);
    } else {
      await interaction.editReply("Das Ticket wurde geschlossen. Transcripts sind für diesen Server deaktiviert.");
    }
    return;
  }

  if (!transcriptsEnabled) {
    await interaction.editReply("Das Ticket wurde geschlossen. Transcripts sind für diesen Server deaktiviert.");
    return;
  }
  const deliveryStatus = transcriptSentToRequester
    ? "Der Transcript-Link wurde dir zusätzlich per DM gesendet."
    : "Die DM-Zustellung ist fehlgeschlagen; der Transcript-Link liegt im Archivkanal.";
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
    await showCloseReasonModal(interaction);
  } else if (interaction.customId.startsWith("wolf-ticket:close:")) {
    const expectedChannelId = interaction.customId.slice("wolf-ticket:close:".length);
    if (expectedChannelId !== interaction.channelId) {
      await interaction.reply({ content: "Dieser Ticketdialog gehört zu einem anderen Kanal.", ephemeral: true });
      return;
    }
    await closeTicket(interaction);
  } else if (interaction.customId.startsWith("wolf-ticket:rate:")) {
    const match = interaction.customId.match(/^wolf-ticket:rate:([0-9a-f-]{36}):([1-5])$/i);
    if (!match) {
      await interaction.reply({ content: "Diese Ticket-Bewertung ist ungültig.", ephemeral: true });
      return;
    }
    const [, transcriptId, ratingText] = match;
    await interaction.deferUpdate();
    let result;
    try {
      result = await submitTicketRating(transcriptId, interaction.user.id, Number(ratingText));
    } catch (error) {
      const alreadyRated = error.response?.status === 409;
      await interaction.followUp({
        content: alreadyRated
          ? "Dieses Ticket wurde bereits bewertet oder die Bewertung wurde deaktiviert."
          : "Deine Bewertung konnte nicht gespeichert werden. Bitte versuche es später erneut.",
        ephemeral: true,
      });
      return;
    }

    if (result.channelId) {
      try {
        const guild = await interaction.client.guilds.fetch(result.guildId);
        const channel = await guild.channels.fetch(result.channelId);
        if (channel?.isTextBased() && channel.isSendable()) {
          const stars = `${"⭐".repeat(result.rating)}${"☆".repeat(5 - result.rating)}`;
          await channel.send({
            embeds: [new EmbedBuilder()
              .setColor(0x8e73d8)
              .setTitle("Neue Ticket-Bewertung")
              .addFields(
                { name: "Ticket", value: `#${result.ticketName}`, inline: true },
                { name: "Bewertung", value: `${stars} (${result.rating}/5)`, inline: true },
                { name: "Bewertet von", value: `<@${interaction.user.id}>`, inline: true },
              )
              .setTimestamp()],
            allowedMentions: { parse: [] },
          });
        }
      } catch (error) {
        console.error(`[Ticket] Bewertung konnte nicht im Zielkanal veröffentlicht werden (${result.guildId}):`, error);
      }
    }

    const transcriptButton = interaction.message.components
      .flatMap((row) => row.components)
      .find((component) => component.style === ButtonStyle.Link && component.url);
    const components = transcriptButton
      ? [new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setLabel("View Transcript")
        .setStyle(ButtonStyle.Link)
        .setURL(transcriptButton.url))]
      : [];
    await interaction.editReply({
      content: "Vielen Dank für deine Bewertung!",
      embeds: interaction.message.embeds.map((embed) => embed.toJSON()),
      components,
    });
  }
}

module.exports = {
  handleTicketButton,
  handleTicketCategorySelect,
  handleTicketCategorySubmit,
  createTranscriptBuffer,
  fetchTicketHistory,
  renderTranscriptHtml,
};
