import { randomUUID } from "node:crypto";
import {
  fetchBotGuildChannels,
  fetchBotRoles,
  fetchBotTextChannels,
  readDashboardSession,
} from "../../../lib/server/auth.mjs";
import {
  createUserNotification,
  getGuildSettings,
  hasBotJoinedGuild,
  saveGuildLogChannel,
  saveGuildSettings,
  getGuildTicketPanels,
  saveGuildTicketPanel,
  setGuildTicketModuleEnabled,
  getUserPreferences,
} from "../../../lib/server/db.mjs";

export const prerender = false;

async function getAuthorizedGuild(request, guildId) {
  if (!/^\d{17,20}$/.test(guildId)) return { response: new Response("Ungültige Server-ID.", { status: 400 }) };
  const session = await readDashboardSession(request);
  if (!session) return { response: new Response("Bitte melde dich mit Discord an.", { status: 401 }) };
  const guild = session.guilds.find((entry) => entry.id === guildId);
  if (!guild) return { response: new Response("Keine Verwaltungsberechtigung für diesen Server.", { status: 403 }) };
  if (!await hasBotJoinedGuild(guildId)) return { response: new Response("Wolf ist diesem Server noch nicht beigetreten.", { status: 409 }) };
  return { session, guild };
}

export async function GET({ request, params }) {
  const access = await getAuthorizedGuild(request, params.guildId);
  if (access.response) return access.response;

  const [settings, channels] = await Promise.all([
    getGuildSettings(params.guildId),
    fetchBotTextChannels(params.guildId),
  ]);
  return Response.json({ settings, channels });
}

export async function POST({ request, params }) {
  const access = await getAuthorizedGuild(request, params.guildId);
  if (access.response) return access.response;

  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return new Response("Ungültige Anfragequelle.", { status: 403 });
  }

  const form = await request.formData();
  const isAutosave = request.headers.get("x-wolf-autosave") === "true";
  const settingsSection = String(form.get("settings_section") || "");
  if (settingsSection === "ticket") {
    const action = String(form.get("ticket_action") || "save_panel");
    if (action === "toggle_module") {
      const enabled = form.get("enabled") === "true";
      await setGuildTicketModuleEnabled(params.guildId, enabled);
      return Response.json({ ok: true, enabled });
    }
    if (action !== "save_panel" && action !== "publish_panel") {
      return Response.json({ ok: false, error: "Ungültige Ticket-Aktion." }, { status: 400 });
    }

    const panelIdInput = String(form.get("panel_id") || "");
    const panelName = String(form.get("panel_name") || "").trim();
    const categoryId = String(form.get("category_id") || "");
    const supportRoleId = String(form.get("support_role_id") || "");
    const panelChannelId = String(form.get("panel_channel_id") || "");
    const panels = await getGuildTicketPanels(params.guildId);
    if (panelIdInput && !/^[a-zA-Z0-9-]{1,64}$/.test(panelIdInput)) {
      return Response.json({ ok: false, error: "Ungültige Panel-ID." }, { status: 400 });
    }
    const currentPanel = panelIdInput
      ? panels.find((panel) => panel.panel_id === panelIdInput)
      : null;
    if (panelIdInput && !currentPanel) {
      return Response.json({ ok: false, error: "Dieses Ticket-Panel wurde nicht gefunden." }, { status: 404 });
    }
    if (panelName.length < 1 || panelName.length > 100) {
      return Response.json({ ok: false, error: "Der Panel-Name muss zwischen 1 und 100 Zeichen lang sein." }, { status: 400 });
    }

    const [channels, roles] = await Promise.all([
      fetchBotGuildChannels(params.guildId),
      fetchBotRoles(params.guildId),
    ]);
    const validCategory = channels.some((channel) =>
      channel.id === categoryId && channel.type === 4,
    );
    const validPanelChannel = channels.some((channel) =>
      channel.id === panelChannelId && (channel.type === 0 || channel.type === 5),
    );
    const validSupportRole = roles.some((role) => role.id === supportRoleId);
    if (!validCategory || !validPanelChannel || !validSupportRole) {
      return Response.json({ ok: false, error: "Wähle eine gültige Kategorie, Support-Rolle und einen Textkanal." }, { status: 400 });
    }

    const panel = {
      panel_id: currentPanel?.panel_id || randomUUID(),
      name: panelName,
      category_id: categoryId,
      support_role_id: supportRoleId,
      panel_channel_id: panelChannelId,
      message_id: currentPanel?.panel_channel_id === panelChannelId ? currentPanel.message_id : null,
    };
    await saveGuildTicketPanel(params.guildId, panel);

    if (action === "publish_panel") {
      if (!process.env.TOKEN) {
        return Response.json({ ok: false, error: "Der Bot-Token fehlt oder ist ungültig." }, { status: 503 });
      }

      try {
        const messagesUrl = `https://discord.com/api/v10/channels/${encodeURIComponent(panelChannelId)}/messages`;
        const messageBody = JSON.stringify({
          content: `🎫 **${panel.name}**\nBenötigst du Hilfe? Klicke auf den Button, um ein privates Ticket zu öffnen.`,
          allowed_mentions: { parse: [] },
          components: [{
            type: 1,
            components: [{
              type: 2,
              style: 1,
              label: "Ticket erstellen",
              custom_id: `wolf-ticket:create:${panel.panel_id}`,
            }],
          }],
        });
        const sendPanelMessage = (method, messageId = null) => fetch(
          `${messagesUrl}${messageId ? `/${encodeURIComponent(messageId)}` : ""}`,
          {
            method,
            headers: {
              Authorization: `Bot ${process.env.TOKEN}`,
              "Content-Type": "application/json",
            },
            body: messageBody,
          },
        );
        let response = await sendPanelMessage(
          panel.message_id ? "PATCH" : "POST",
          panel.message_id,
        );
        if (response.status === 404 && panel.message_id) {
          panel.message_id = null;
          await saveGuildTicketPanel(params.guildId, panel);
          response = await sendPanelMessage("POST");
        }
        if (!response.ok) {
          console.error(`[Dashboard] Ticket-Panel konnte nicht veröffentlicht werden (HTTP ${response.status}).`);
          const error = response.status === 401
            ? "Der Bot-Token fehlt oder ist ungültig."
            : response.status === 403
              ? "Wolf darf in diesem Kanal keine Nachrichten senden oder Komponenten verwenden."
              : response.status === 404
                ? "Der ausgewählte Panel-Kanal oder die Nachricht existiert nicht mehr."
                : "Discord konnte das Ticket-Panel nicht veröffentlichen.";
          return Response.json({ ok: false, error }, { status: response.status });
        }
        const message = await response.json();
        panel.message_id = message.id;
        await saveGuildTicketPanel(params.guildId, panel);
      } catch (error) {
        console.error("[Dashboard] Discord-Ticket-Panel konnte nicht erreicht werden:", error);
        return Response.json({ ok: false, error: "Discord konnte das Ticket-Panel nicht erreichen." }, { status: 502 });
      }
    }

    if (isAutosave) return Response.json({ ok: true, panel, published: action === "publish_panel" });

    const language = (await getUserPreferences(access.session.user.id)).language;
    await createUserNotification(
      access.session.user.id,
      language === "en" ? "Ticket panel saved" : "Ticket-Panel gespeichert",
      language === "en"
        ? `The ticket panel was updated for ${access.guild.name}.`
        : `Das Ticket-Panel für ${access.guild.name} wurde aktualisiert.`,
    );
    const result = action === "publish_panel" ? "panel=published" : "saved=1";
    return new Response(null, {
      status: 303,
      headers: { Location: `/dashboard/${params.guildId}/ticket?${result}` },
    });
  }

  if (settingsSection === "logging") {
    const logChannelId = String(form.get("log_channel_id") || "");
    const channels = await fetchBotTextChannels(params.guildId);
    if (logChannelId && !channels.some((channel) => channel.id === logChannelId)) {
      return new Response("Wähle einen gültigen Textkanal für das Logging.", {
        status: 400,
      });
    }

    await saveGuildLogChannel(params.guildId, logChannelId || null);
    if (isAutosave) return Response.json({ ok: true });

    const language = (await getUserPreferences(access.session.user.id)).language;
    await createUserNotification(
      access.session.user.id,
      language === "en" ? "Logging settings updated" : "Logging-Einstellungen gespeichert",
      language === "en"
        ? `Server logging was updated for ${access.guild.name}.`
        : `Das Server-Logging für ${access.guild.name} wurde aktualisiert.`,
    );

    return new Response(null, {
      status: 303,
      headers: { Location: `/dashboard/${params.guildId}/logging?saved=1` },
    });
  }

  const welcomeEnabled = form.get("welcome_enabled") === "on";
  const leaveEnabled = form.get("leave_enabled") === "on";
  const welcomeChannelId = String(form.get("welcome_channel_id") || "");
  const leaveChannelId = String(form.get("leave_channel_id") || "");
  const welcomeMessage = String(form.get("welcome_message") || "").trim();
  const leaveMessage = String(form.get("leave_message") || "").trim();
  const channels = await fetchBotTextChannels(params.guildId);
  const validChannelIds = new Set(channels.map((channel) => channel.id));

  if (
    (welcomeEnabled && !validChannelIds.has(welcomeChannelId)) ||
    (leaveEnabled && !validChannelIds.has(leaveChannelId))
  ) {
    return new Response("Wähle für aktivierte Nachrichten einen gültigen Textkanal.", {
      status: 400,
    });
  }
  if (
    welcomeMessage.length < 1 ||
    welcomeMessage.length > 1000 ||
    leaveMessage.length < 1 ||
    leaveMessage.length > 1000
  ) {
    return new Response("Nachrichten müssen zwischen 1 und 1000 Zeichen lang sein.", {
      status: 400,
    });
  }

  await saveGuildSettings(params.guildId, {
    welcome_enabled: welcomeEnabled,
    welcome_channel_id: welcomeEnabled ? welcomeChannelId : null,
    welcome_message: welcomeMessage,
    leave_enabled: leaveEnabled,
    leave_channel_id: leaveEnabled ? leaveChannelId : null,
    leave_message: leaveMessage,
  });
  if (isAutosave) return Response.json({ ok: true });

  const language = (await getUserPreferences(access.session.user.id)).language;
  await createUserNotification(
    access.session.user.id,
    language === "en" ? "Server settings updated" : "Server-Einstellungen gespeichert",
    language === "en"
      ? `Welcome and leave messages were updated for ${access.guild.name}.`
      : `Willkommens- und Abschiedsnachrichten für ${access.guild.name} wurden aktualisiert.`,
  );

  return new Response(null, {
    status: 303,
    headers: { Location: `/dashboard/${params.guildId}/willkommen?saved=1` },
  });
}
