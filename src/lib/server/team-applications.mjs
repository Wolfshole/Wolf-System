import { getGuildTeamFeatureSettings } from "./db.mjs";
import { discordRequest } from "./team-roster.mjs";
import { sanitizeTeamFeatureSettings } from "../team-feature-settings.mjs";

const escapeMarkdown = (text) => String(text ?? "").replace(/[\\*_`~|>\[\]()]/g, "\\$&");

export async function getApplicationSettings(guildId) {
  return sanitizeTeamFeatureSettings("applications", await getGuildTeamFeatureSettings(guildId, "applications"));
}

/**
 * Meldet eine neue Bewerbung im gewählten Kanal. Fehler werden nur protokolliert,
 * damit eine fehlgeschlagene Meldung die Bewerbung nicht verhindert.
 */
export async function notifyNewApplication({ guildId, origin, positionTitle, userId, settings }) {
  try {
    const { channelId } = settings || await getApplicationSettings(guildId);
    if (!channelId) return false;
    const response = await discordRequest("POST", `/channels/${channelId}/messages`, {
      embeds: [{
        title: "Neue Bewerbung",
        color: 0x6366f1,
        description: `<@${userId}> hat sich auf **${escapeMarkdown(String(positionTitle || "eine Stelle").slice(0, 100))}** beworben.`,
        fields: [{ name: "Bearbeiten", value: `[Im Team-Dashboard öffnen](${origin}/team-dashboard/${guildId}/eingang)` }],
        timestamp: new Date().toISOString(),
      }],
      allowed_mentions: { parse: [] },
    });
    if (!response.ok) console.warn(`[Bewerbungen] Meldung in Kanal ${channelId} fehlgeschlagen (HTTP ${response.status}).`);
    return response.ok;
  } catch (error) {
    console.warn(`[Bewerbungen] Meldung für ${guildId} fehlgeschlagen:`, error.message);
    return false;
  }
}
