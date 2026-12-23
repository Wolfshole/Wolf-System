import { getGuildTeamFeatureSettings } from "./db.mjs";
import { discordRequest } from "./team-roster.mjs";
import { sanitizeTeamFeatureSettings } from "../team-feature-settings.mjs";

export async function getConcernSettings(guildId) {
  return sanitizeTeamFeatureSettings("concerns", await getGuildTeamFeatureSettings(guildId, "concerns"));
}

/**
 * Meldet ein neues Kummerkasten-Anliegen im Log-Kanal. Der Inhalt bleibt vertraulich: Es wird nur gemeldet,
 * dass ein Anliegen eingegangen ist (bei anonymen ohne Namen). Fehler werden nur protokolliert.
 */
export async function logNewConcern({ guildId, origin, userId, isAnonymous, settings }) {
  try {
    const { logEnabled, logChannelId } = settings || await getConcernSettings(guildId);
    if (!logEnabled || !logChannelId) return false;
    const response = await discordRequest("POST", `/channels/${logChannelId}/messages`, {
      embeds: [{
        title: "Neues Anliegen im Kummerkasten",
        color: 0xf59e0b,
        description: isAnonymous ? "Ein Teammitglied hat anonym ein Anliegen eingereicht." : `<@${userId}> hat ein Anliegen eingereicht.`,
        fields: [{ name: "Bearbeiten", value: `[Im Team-Dashboard öffnen](${origin}/team-dashboard/${guildId}/kummerkasten)` }],
        timestamp: new Date().toISOString(),
      }],
      allowed_mentions: { parse: [] },
    });
    if (!response.ok) console.warn(`[Kummerkasten] Log in Kanal ${logChannelId} fehlgeschlagen (HTTP ${response.status}).`);
    return response.ok;
  } catch (error) {
    console.warn(`[Kummerkasten] Log für ${guildId} fehlgeschlagen:`, error.message);
    return false;
  }
}
