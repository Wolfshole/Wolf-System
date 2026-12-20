import { botApiAuthorized } from "../../../../lib/server/bot-api.mjs";
import {
  getGuildTeamConfig,
  getGuildTeamFeatureSettings,
  getGuildTeamFeatures,
  recordTeamVoiceSupport,
} from "../../../../lib/server/db.mjs";
import { defaultTeamFeatures } from "../../../../lib/team-features.mjs";
import { sanitizeTeamFeatureSettings } from "../../../../lib/team-feature-settings.mjs";

export const prerender = false;

const isDiscordId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);

// Der Bot meldet alle Mitglieder eines Sprachkanals. Das Dashboard prüft, ob es der Support-Kanal ist,
// und zählt pro Teammitglied und Nutzer einen Voice-Support-Fall.
export async function POST({ request, params }) {
  if (!botApiAuthorized(request)) return new Response("Nicht autorisiert.", { status: 401 });
  if (!isDiscordId(params.guildId)) return new Response("Ungültige Server-ID.", { status: 400 });

  const body = await request.json().catch(() => null);
  const validMembers = Array.isArray(body?.members) && body.members.length >= 1 && body.members.length <= 50 &&
    body.members.every((member) => isDiscordId(member?.id) && Array.isArray(member.roles) &&
      member.roles.length <= 250 && member.roles.every(isDiscordId));
  if (!body || !isDiscordId(body.channelId) || !validMembers) {
    return new Response("Ungültige Voice-Support-Daten.", { status: 400 });
  }

  const features = { ...defaultTeamFeatures, ...(await getGuildTeamFeatures(params.guildId)) };
  const settings = sanitizeTeamFeatureSettings("activity", await getGuildTeamFeatureSettings(params.guildId, "activity"));
  if (!features.activity || !settings.includeVoiceSupport || settings.supportVoiceChannelId !== body.channelId) {
    return Response.json({ stored: 0 });
  }

  const config = await getGuildTeamConfig(params.guildId);
  const teamRoleIds = new Set([...config.leadRoleIds, ...config.rankRoleIds]);
  const isTeam = (member) => member.roles.some((roleId) => teamRoleIds.has(roleId));
  const supporters = body.members.filter(isTeam);
  const users = body.members.filter((member) => !isTeam(member));

  let stored = 0;
  for (const supporter of supporters) {
    for (const user of users) {
      if (await recordTeamVoiceSupport({ guildId: params.guildId, supporterId: supporter.id, userId: user.id })) stored += 1;
    }
  }
  return Response.json({ stored }, { status: stored ? 201 : 200 });
}
