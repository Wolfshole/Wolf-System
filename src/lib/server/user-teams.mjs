import { fetchBotGuildMember } from "./auth.mjs";
import {
  getAllGuildTeamConfigs,
  getBotGuilds,
  getGuildTeamFeatures,
  getGuildTeamProfileNames,
} from "./db.mjs";
import { defaultTeamFeatures } from "../team-features.mjs";

const MEMBER_LOOKUP_TIMEOUT_MS = 4000;

async function inBatches(items, size, task) {
  const results = [];
  for (let index = 0; index < items.length; index += size) {
    results.push(...await Promise.all(items.slice(index, index + size).map(task)));
  }
  return results;
}

/**
 * Ermittelt die Teams (Server mit Wolf), in denen der Nutzer Zugriff aufs Team-Dashboard hat:
 * als Server-Admin oder mit einer Leitungs-/Rangrolle. Reine Logik, alle Abhängigkeiten werden übergeben.
 */
export async function findUserTeams({ userId, adminGuildIds, botGuilds, configs, fetchMember, teamDashboardEnabled, profileNames }) {
  const admin = new Set(adminGuildIds);
  const checked = await inBatches(botGuilds, 8, async (guild) => {
    const config = configs.get(guild.guild_id);
    const teamRoleIds = new Set([...(config?.leadRoleIds ?? []), ...(config?.rankRoleIds ?? [])]);
    if (admin.has(guild.guild_id)) return { guild, isAdmin: true };
    if (!teamRoleIds.size) return null;
    try {
      const member = await fetchMember(guild.guild_id, userId);
      return member?.roles?.some((roleId) => teamRoleIds.has(roleId)) ? { guild, isAdmin: false } : null;
    } catch {
      return null;
    }
  });
  const candidates = checked.filter(Boolean);
  // Server-Admins kommen immer hinein, alle anderen nur bei aktiviertem Team-Dashboard.
  const enabled = await Promise.all(candidates.map((entry) => entry.isAdmin || teamDashboardEnabled(entry.guild.guild_id)));
  const teams = candidates.filter((_, index) => enabled[index]);
  const names = await profileNames(teams.map((entry) => entry.guild.guild_id));
  return teams
    .map(({ guild, isAdmin }) => ({
      id: guild.guild_id,
      name: names.get(guild.guild_id) || `${guild.name} Team`,
      icon: guild.icon ? `https://cdn.discordapp.com/icons/${guild.guild_id}/${guild.icon}.png?size=128` : null,
      isAdmin,
    }))
    .sort((left, right) => left.name.localeCompare(right.name, "de"));
}

export async function loadUserTeams(session) {
  const withTimeout = (promise) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("Zeitüberschreitung")), MEMBER_LOOKUP_TIMEOUT_MS)),
  ]);
  return findUserTeams({
    userId: session.user.id,
    adminGuildIds: session.guilds.map((guild) => guild.id),
    botGuilds: await getBotGuilds(),
    configs: await getAllGuildTeamConfigs(),
    fetchMember: (guildId, userId) => withTimeout(fetchBotGuildMember(guildId, userId)),
    teamDashboardEnabled: async (guildId) => ({ ...defaultTeamFeatures, ...(await getGuildTeamFeatures(guildId)) }).team_profile,
    profileNames: getGuildTeamProfileNames,
  });
}
