const axios = require("axios");
const { PermissionFlagsBits } = require("discord.js");
const { resolveRelease } = require("./version");

const BOT_VERSION = resolveRelease();

const API_URL =
  process.env.API_URL || process.env.DASHBOARD_URL || "http://localhost:4321";
const API_KEY = process.env.BOT_API_KEY;

console.log(`[API] Verbunden mit: ${API_URL}`);

const client = axios.create({
  baseURL: API_URL,
  timeout: 10000,
  headers: { "x-api-key": API_KEY },
});

/**
 * Holt die Guild-Settings (Welcome/Leave-Channel & Nachrichten, Prefix, etc.)
 */
async function getGuildSettings(guildId) {
  try {
    const res = await client.get(`/api/guilds/${guildId}`);
    const s = res.data || {};
    return {
      welcomeEnabled: Boolean(s.welcome_enabled ?? s.welcome),
      welcomeChannel: s.welcome_channel_id,
      welcomeMessage: s.welcome_message,
      leaveEnabled: Boolean(s.leave_enabled),
      leaveChannel: s.leave_channel_id,
      leaveMessage: s.leave_message,
      prefix: s.prefix,
      language: s.language,
      muteRoleId: s.mute_role_id,
      jailRoleId: s.jail_role_id,
      logChannelId: s.log_channel_id,
      reportChannelId: s.report_channel_id,
      moderationRoles: s.moderation_roles || {},
      moderationSettings: s.moderation_settings || {},
      ticketCategoryId: s.ticket_category_id,
      supportVoiceChannelId: s.support_voice_channel_id,
      tickets: {
        ...(s.tickets || {}),
        transcriptChannelId: s.ticket_transcript_channel_id || null,
        transcriptsEnabled: s.ticket_transcripts_enabled !== false,
        ratingEnabled: Boolean(s.tickets?.rating?.enabled),
        ratingQuestion: s.tickets?.rating?.question || "Wie zufrieden bist du mit unserem Support?",
        ratingChannelId: s.tickets?.rating?.channelId || null,
      },
      modules: s.modules || {},
    };
  } catch (error) {
    console.error(`[API] Guild-Settings konnten nicht geladen werden (${guildId}):`, error.message);
    throw error;
  }
}

function isModerationAccessAllowed({
  isGuildOwner,
  isAdministrator,
  memberRoleIds,
  configuredRoleIds,
  fallbackPermissionRequired,
  fallbackPermissionGranted,
}) {
  if (isGuildOwner || isAdministrator) return true;
  if (configuredRoleIds.length > 0) {
    return configuredRoleIds.some((roleId) => memberRoleIds.includes(roleId));
  }
  return !fallbackPermissionRequired || fallbackPermissionGranted;
}

const moderationPermissionByCommand = {
  ban: "ban",
  banlist: "ban",
  clear: null,
  kick: "kick",
  mute: "mute",
  unban: "ban",
  warn: "warn",
  warnings: "modLogsView",
};

function getModerationPermissionRoleIds(moderationRoles, commandName) {
  const permissionName = moderationPermissionByCommand[commandName];
  if (!permissionName) return [];

  if (permissionName === "ban") {
    return [...new Set([
      ...(Array.isArray(moderationRoles.ban) ? moderationRoles.ban : []),
      ...(Array.isArray(moderationRoles.banlist) ? moderationRoles.banlist : []),
      ...(Array.isArray(moderationRoles.unban) ? moderationRoles.unban : []),
    ])];
  }
  if (Array.isArray(moderationRoles[permissionName])) {
    return moderationRoles[permissionName];
  }
  if (permissionName === "modLogsView" && Array.isArray(moderationRoles.warnings)) {
    return moderationRoles.warnings;
  }
  return [];
}

async function getModerationCommandAccess(interaction, commandName, fallbackPermission) {
  const settings = await getGuildSettings(interaction.guild.id);
  const enabled =
    settings.modules.moderation !== false &&
    settings.modules[commandName] !== false;
  if (!enabled) return { enabled: false, authorized: false, blacklistedRoleIds: [] };

  const configuredRoleIds = getModerationPermissionRoleIds(settings.moderationRoles, commandName);
  const blacklistedRoleIds = Array.isArray(settings.moderationRoles.blacklist)
    ? settings.moderationRoles.blacklist
    : [];
  const memberPermissions = interaction.member?.permissions;
  const isAdministrator =
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    false;
  const fallbackPermissionGranted = fallbackPermission
    ? memberPermissions?.has(fallbackPermission) ||
      interaction.memberPermissions?.has(fallbackPermission) ||
      false
    : true;

  return {
    enabled: true,
    authorized: isModerationAccessAllowed({
      isGuildOwner: interaction.guild.ownerId === interaction.user.id,
      isAdministrator,
      memberRoleIds: [...(interaction.member?.roles?.cache?.keys() || [])],
      configuredRoleIds,
      fallbackPermissionRequired: Boolean(fallbackPermission),
      fallbackPermissionGranted,
    }),
    blacklistedRoleIds,
  };
}

async function recordModerationActivity({ guildId, moderatorId, targetId = null, action, reason = "" }) {
  try {
    await client.post(`/api/guilds/${guildId}/moderation-activity`, {
      moderatorId,
      targetId,
      action,
      reason,
    });
  } catch (error) {
    console.error(`[Moderation] ${action}-Aktivität konnte nicht protokolliert werden (${guildId}):`, error.message);
  }
}

async function recordVoiceSupport({ guildId, channelId, members }) {
  try {
    await client.post(`/api/guilds/${guildId}/voice-support`, { channelId, members });
  } catch (error) {
    console.error(`[VoiceSupport] Aktivität konnte nicht protokolliert werden (${guildId}):`, error.message);
  }
}

// Fasst viele schnelle Änderungen (z. B. mehrere Rollenwechsel) zu einer Aktualisierung der Teamliste zusammen.
const rosterRefreshTimers = new Map();
function requestTeamRosterRefresh(guildId, delayMs = 5000) {
  clearTimeout(rosterRefreshTimers.get(guildId));
  rosterRefreshTimers.set(guildId, setTimeout(async () => {
    rosterRefreshTimers.delete(guildId);
    try {
      await client.post(`/api/guilds/${guildId}/team-roster`);
    } catch (error) {
      console.error(`[Teamliste] Aktualisierung konnte nicht angestoßen werden (${guildId}):`, error.message);
    }
  }, delayMs));
}

/**
 * Prüft, ob ein Command auf diesem Server aktiviert ist
 */
async function isCommandEnabled(guildId, commandName) {
  try {
    const res = await client.get(`/api/guilds/${guildId}/modules`);
    const modules = res.data || {};
    const commandModules = {
      ban: "moderation",
      banlist: "moderation",
      clear: "moderation",
      kick: "moderation",
      mute: "moderation",
      report: "moderation",
      unban: "moderation",
      warn: "moderation",
      warnings: "moderation",
    };
    const moduleKey = commandModules[commandName] || commandName;
    return modules[moduleKey] !== false && modules[commandName] !== false;
  } catch (error) {
    console.error(`[API] Modulstatus konnte nicht geladen werden (${commandName}):`, error.message);
    throw error;
  }
}

async function syncBotGuilds(botClient, { quiet = false } = {}) {
  try {
    const guilds = botClient.guilds.cache.map(({ id, name, icon }) => ({
      id,
      name,
      icon,
    }));
    await client.post("/api/internal/guilds/sync", { guilds, version: BOT_VERSION });
    if (!quiet) {
      console.log(`[API] ${guilds.length} Server mit dem Dashboard synchronisiert.`);
    }
  } catch (error) {
    console.error("[API] Bot-Server konnten nicht synchronisiert werden:", error.message);
    throw error;
  }
}

async function storeWarning(warning) {
  try {
    const response = await client.post(`/api/guilds/${warning.guildId}/warnings`, {
      userId: warning.userId,
      moderatorId: warning.moderatorId,
      reason: warning.reason,
    });
    return response.data;
  } catch (error) {
    console.error(`[API] Verwarnung konnte nicht gespeichert werden (${warning.guildId}):`, error.message);
    throw error;
  }
}

async function getDueTemporaryBans() {
  try {
    const response = await client.get("/api/internal/temporary-bans");
    return response.data;
  } catch (error) {
    console.error("[API] Abgelaufene temporäre Banns konnten nicht geladen werden:", error.message);
    throw error;
  }
}

async function storeTicketTranscript({ guildId, channelId, requesterId, ticketName, closedReason, html }) {
  try {
    const response = await client.post("/api/internal/ticket-transcripts", {
      guildId,
      channelId,
      requesterId,
      ticketName,
      closedReason,
      html,
    }, {
      maxBodyLength: 5 * 1024 * 1024,
      maxContentLength: 5 * 1024 * 1024,
    });
    return response.data.transcriptId;
  } catch (error) {
    console.error(`[Ticket] Transcript konnte nicht gespeichert werden (${channelId}):`, error.message);
    throw error;
  }
}

async function submitTicketRating(transcriptId, userId, rating) {
  try {
    const response = await client.post("/api/internal/ticket-ratings", {
      transcriptId,
      userId,
      rating,
    });
    return response.data;
  } catch (error) {
    console.error(`[Ticket] Bewertung konnte nicht gespeichert werden (${transcriptId}):`, error.message);
    throw error;
  }
}

async function scheduleTemporaryBan(guildId, userId, expiresAt) {
  try {
    await client.post("/api/internal/temporary-bans", {
      action: "schedule",
      guildId,
      userId,
      expiresAt,
    });
  } catch (error) {
    console.error(`[API] Temporärer Bann konnte nicht geplant werden (${guildId}/${userId}):`, error.message);
    throw error;
  }
}

async function removeTemporaryBan(guildId, userId) {
  try {
    await client.post("/api/internal/temporary-bans", {
      action: "remove",
      guildId,
      userId,
    });
  } catch (error) {
    console.error(`[API] Temporärer Bann konnte nicht entfernt werden (${guildId}/${userId}):`, error.message);
    throw error;
  }
}

async function getWarnings(guildId, userId) {
  try {
    const res = await client.get(`/api/guilds/${guildId}/warnings`, {
      params: { user_id: userId },
    });
    return res.data;
  } catch (error) {
    console.error(`[API] Verwarnungen konnten nicht geladen werden (${guildId}/${userId}):`, error.message);
    throw error;
  }
}

module.exports = {
  getGuildSettings,
  getModerationCommandAccess,
  getModerationPermissionRoleIds,
  isModerationAccessAllowed,
  recordModerationActivity,
  recordVoiceSupport,
  requestTeamRosterRefresh,
  isCommandEnabled,
  syncBotGuilds,
  storeWarning,
  getDueTemporaryBans,
  storeTicketTranscript,
  submitTicketRating,
  scheduleTemporaryBan,
  removeTemporaryBan,
  getWarnings,
};
