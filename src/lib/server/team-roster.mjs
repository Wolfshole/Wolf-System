import { fetchBotGuildMembers } from "./auth.mjs";
import {
  getGuildTeamCareerSettings,
  getGuildTeamConfig,
  getGuildTeamFeatureSettings,
  getGuildTeamFeatures,
  saveGuildTeamFeatureSettings,
} from "./db.mjs";
import { defaultTeamFeatures } from "../team-features.mjs";
import { sanitizeTeamFeatureSettings } from "../team-feature-settings.mjs";

const DISCORD_API = "https://discord.com/api/v10";
// Die gesendete Nachricht wird hier gemerkt, damit sie später bearbeitet statt neu gepostet wird.
const STATE_KEY = "discord_roster_state";
const EMBED_COLOR = 0x6366f1;
const EMBED_TOTAL_BUDGET = 5800; // Discord erlaubt 6000 Zeichen pro Nachricht.

export class TeamRosterError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "TeamRosterError";
    this.status = status;
  }
}

const escapeMarkdown = (text) => String(text ?? "").replace(/[\\*_`~|>]/g, "\\$&");
const memberName = (member) => member.nickname || member.username || member.userId;

function joinLimited(items, separator, limit) {
  let text = "";
  for (let index = 0; index < items.length; index += 1) {
    const rest = items.length - index;
    const tail = `… und ${rest} weitere`;
    const next = text ? `${text}${separator}${items[index]}` : items[index];
    const reserve = rest > 1 ? separator.length + `… und ${rest - 1} weitere`.length : 0;
    if (next.length + reserve > limit) return text ? `${text}${separator}${tail}` : tail;
    text = next;
  }
  return text;
}

/**
 * Baut die Discord-Nachricht. `groups` ist eine geordnete Liste aus
 * { name, members: [{ userId, username, nickname }] }.
 */
export function buildTeamRosterPayload({ headerText = "", style = "standard", groups = [], now = new Date() }) {
  const header = String(headerText || "").trim().slice(0, 3000);
  const total = groups.reduce((sum, group) => sum + group.members.length, 0);
  const render = (member) => (style === "names" ? escapeMarkdown(memberName(member)) : `<@${member.userId}>`);
  const embed = { color: EMBED_COLOR, timestamp: now.toISOString() };
  let truncated = false;

  if (style === "compact") {
    const lines = [];
    let used = header.length ? header.length + 2 : 0;
    for (const group of groups) {
      const line = `**${escapeMarkdown(group.name)}** · ${joinLimited(group.members.map(render), ", ", 600)}`;
      if (used + line.length + 1 > 4000) { truncated = true; break; }
      lines.push(line);
      used += line.length + 1;
    }
    embed.description = [header, lines.join("\n")].filter(Boolean).join("\n\n") || "Noch keine Teammitglieder.";
  } else {
    if (header) embed.description = header;
    let budget = EMBED_TOTAL_BUDGET - header.length - 60;
    const fields = [];
    for (const group of groups) {
      const name = `${group.name} (${group.members.length})`.slice(0, 256);
      const value = joinLimited(group.members.map(render), style === "names" ? ", " : "\n", 1024);
      if (fields.length >= 25 || name.length + value.length > budget) { truncated = true; break; }
      budget -= name.length + value.length;
      fields.push({ name, value, inline: false });
    }
    if (fields.length) embed.fields = fields;
    else if (!header) embed.description = "Noch keine Teammitglieder.";
  }

  embed.footer = {
    text: `${total} ${total === 1 ? "Mitglied" : "Mitglieder"}${truncated ? " · Liste gekürzt" : ""}`,
  };
  return { content: "", embeds: [embed], allowed_mentions: { parse: [] } };
}

export async function discordRequest(method, path, body) {
  const token = process.env.TOKEN;
  if (!token) throw new TeamRosterError("TOKEN fehlt in der .env.", 500);
  return fetch(`${DISCORD_API}${path}`, {
    method,
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function discordFailure(response) {
  if (response.status === 403) {
    return new TeamRosterError("Der Bot darf in diesem Kanal nicht schreiben. Prüfe „Kanal ansehen“, „Nachrichten senden“ und „Links einbetten“.", 403);
  }
  if (response.status === 404) return new TeamRosterError("Der gewählte Kanal wurde auf Discord nicht gefunden.", 404);
  if (response.status === 429) return new TeamRosterError("Discord begrenzt das Senden gerade. Versuche es in ein paar Sekunden erneut.", 429);
  return new TeamRosterError(`Discord hat die Nachricht abgelehnt (HTTP ${response.status}).`, 502);
}

async function writeMessage(channelId, messageId, payload) {
  if (messageId) {
    const edited = await discordRequest("PATCH", `/channels/${channelId}/messages/${messageId}`, payload);
    if (edited.ok) return { id: messageId, created: false };
    // 404 heißt: Die Nachricht wurde gelöscht. Dann wird eine neue gesendet.
    if (edited.status !== 404) throw discordFailure(edited);
  }
  const created = await discordRequest("POST", `/channels/${channelId}/messages`, payload);
  if (!created.ok) throw discordFailure(created);
  return { id: (await created.json()).id, created: true };
}

async function loadGroups(guildId) {
  const [config, careerSettings, rolesResponse, members] = await Promise.all([
    getGuildTeamConfig(guildId),
    getGuildTeamCareerSettings(guildId),
    discordRequest("GET", `/guilds/${encodeURIComponent(guildId)}/roles`),
    fetchBotGuildMembers(guildId),
  ]);
  if (!rolesResponse.ok) throw new TeamRosterError(`Discord-Rollen konnten nicht geladen werden (HTTP ${rolesResponse.status}).`, 502);
  const roleNames = new Map((await rolesResponse.json()).map((role) => [role.id, role.name]));

  const teamRoleIds = new Set([...config.leadRoleIds, ...config.rankRoleIds]);
  const careerOrder = [...careerSettings.careers]
    .sort((left, right) => (left.position ?? 0) - (right.position ?? 0))
    .map((career) => career.roleId);
  // Leitung zuerst, danach die Laufbahnen in ihrer Reihenfolge, zuletzt übrige Rangrollen.
  const order = [...new Set([...config.leadRoleIds, ...careerOrder, ...config.rankRoleIds])]
    .filter((roleId) => teamRoleIds.has(roleId));

  const groups = order.map((roleId) => ({ roleId, name: roleNames.get(roleId) || "Unbekannte Rolle", members: [] }));
  const sorted = [...members].sort((left, right) => memberName(left).localeCompare(memberName(right), "de"));
  for (const member of sorted) {
    const group = groups.find((entry) => member.roles.includes(entry.roleId));
    if (group) group.members.push(member);
  }
  return groups.filter((group) => group.members.length);
}

/**
 * Sendet die Teamliste oder aktualisiert die bereits gesendete Nachricht.
 * Mit `onlyUpdate` wird nichts Neues gepostet, sondern nur eine vorhandene Liste aktualisiert.
 */
export async function sendTeamRoster(guildId, { onlyUpdate = false } = {}) {
  const features = { ...defaultTeamFeatures, ...(await getGuildTeamFeatures(guildId)) };
  if (!features.discord_roster) throw new TeamRosterError("Die Teamliste ist für diesen Server deaktiviert.", 409);

  const settings = sanitizeTeamFeatureSettings("discord_roster", await getGuildTeamFeatureSettings(guildId, "discord_roster"));
  if (!settings.enabled) throw new TeamRosterError("Aktiviere die Teamliste, bevor du sie sendest.", 409);
  if (!settings.channelId) throw new TeamRosterError("Wähle zuerst einen Kanal für die Teamliste.", 400);

  const state = (await getGuildTeamFeatureSettings(guildId, STATE_KEY)) || {};
  const sameChannel = state.channelId === settings.channelId && Boolean(state.messageId);
  if (onlyUpdate && !sameChannel) return { skipped: true };

  const groups = await loadGroups(guildId);
  const payload = buildTeamRosterPayload({ headerText: settings.headerText, style: settings.style, groups });
  const result = await writeMessage(settings.channelId, sameChannel ? state.messageId : "", payload);

  // Wurde der Kanal gewechselt, verschwindet die alte Liste (falls möglich).
  if (state.messageId && state.channelId && !sameChannel) {
    await discordRequest("DELETE", `/channels/${state.channelId}/messages/${state.messageId}`).catch(() => {});
  }
  await saveGuildTeamFeatureSettings(guildId, STATE_KEY, {
    channelId: settings.channelId,
    messageId: result.id,
    updatedAt: new Date().toISOString(),
  });
  return {
    skipped: false,
    created: result.created,
    messageId: result.id,
    memberCount: groups.reduce((sum, group) => sum + group.members.length, 0),
  };
}

/** Aktualisiert eine bereits gesendete Teamliste; Fehler werden nur protokolliert. */
export async function refreshTeamRoster(guildId) {
  try {
    return await sendTeamRoster(guildId, { onlyUpdate: true });
  } catch (error) {
    if (!(error instanceof TeamRosterError) || error.status >= 500 || error.status === 403) {
      console.warn(`[Teamliste] Aktualisierung für ${guildId} fehlgeschlagen:`, error.message);
    }
    return { skipped: true, error: error.message };
  }
}
