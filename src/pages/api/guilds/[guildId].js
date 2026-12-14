import {
  getGuildSettings,
  getGuildTicketRatingSettings,
  getGuildTicketPanels,
} from "../../../lib/server/db.mjs";
import { botApiAuthorized } from "../../../lib/server/bot-api.mjs";

export const prerender = false;

export async function GET({ request, params }) {
  if (!botApiAuthorized(request)) {
    return new Response("Nicht autorisiert.", { status: 401 });
  }
  if (!/^\d{17,20}$/.test(params.guildId)) {
    return new Response("Ungültige Server-ID.", { status: 400 });
  }

  const [settings, panels, rating] = await Promise.all([
    getGuildSettings(params.guildId),
    getGuildTicketPanels(params.guildId),
    getGuildTicketRatingSettings(params.guildId),
  ]);
  const botPanels = panels.map((panel) => {
    let panelSettings = {};
    try { panelSettings = JSON.parse(panel.settings_json || "{}"); } catch { panelSettings = {}; }
    const { settings_json, ...panelData } = panel;
    return { ...panelData, settings: panelSettings };
  });
  return Response.json({
    welcome: settings.welcome_enabled,
    welcome_enabled: settings.welcome_enabled,
    welcome_channel_id: settings.welcome_channel_id,
    welcome_message: settings.welcome_message,
    leave_enabled: settings.leave_enabled,
    leave_channel_id: settings.leave_channel_id,
    leave_message: settings.leave_message,
    log_channel_id: settings.log_channel_id,
    report_channel_id: settings.report_channel_id,
    ticket_transcript_channel_id: settings.ticket_transcript_channel_id,
    ticket_transcripts_enabled: settings.ticket_transcripts_enabled,
    moderation_roles: settings.moderation_roles,
    moderation_settings: settings.moderation_settings,
    modules: settings.modules,
    tickets: {
      enabled: settings.modules.tickets !== false,
      panels: botPanels,
      rating: {
        enabled: rating.enabled,
        question: rating.question,
        channelId: rating.channel_id,
      },
    },
  });
}
