const axios = require("axios");

<<<<<<< HEAD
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
      ticketCategoryId: s.ticket_category_id,
      supportVoiceChannelId: s.support_voice_channel_id,
      tickets: s.tickets || {},
      modules: s.modules || {},
    };
  } catch (error) {
    console.error(`[API] Guild-Settings konnten nicht geladen werden (${guildId}):`, error.message);
    throw error;
  }
}

/**
 * Prüft, ob ein Command auf diesem Server aktiviert ist
 */
async function isCommandEnabled(guildId, commandName) {
  try {
    const res = await client.get(`/api/guilds/${guildId}/modules`);
    const modules = res.data || {};
    return modules[commandName] !== false; // Standardmäßig aktiviert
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
    await client.post("/api/internal/guilds/sync", { guilds });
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
    await client.post(`/api/guilds/${warning.guildId}/warnings`, {
      userId: warning.userId,
      moderatorId: warning.moderatorId,
      reason: warning.reason,
    });
  } catch (error) {
    console.error(`[API] Verwarnung konnte nicht gespeichert werden (${warning.guildId}):`, error.message);
    throw error;
=======
const DASHBOARD_URL = process.env.DASHBOARD_URL || "http://localhost:4321";

console.log(`[API] Dashboard verbunden mit: ${DASHBOARD_URL}`);

function botHeaders() {
  return process.env.BOT_API_KEY ? { "X-Bot-Api-Key": process.env.BOT_API_KEY } : {};
}

async function getGuildSettings(guildId) {
  try {
    const res = await axios.get(`${DASHBOARD_URL}/api/guilds/${guildId}`, {
      headers: botHeaders(),
    });
    return res.data;
  } catch (error) {
    console.warn(`[API] Konnte Server-Einstellungen nicht abrufen (${guildId})`);
    return null;
  }
}

/** Prüft, ob das Modul eines Commands für den Server aktiviert ist. */
async function isCommandEnabled(guildId, commandName) {
  const settings = await getGuildSettings(guildId);
  if (!settings) return true;

  const commandModules = {
    warn: "moderation",
    warnings: "moderation",
    ban: "moderation",
    banlist: "moderation",
    kick: "moderation",
    unban: "moderation",
    clear: "moderation",
  };
  const moduleName = commandModules[commandName];
  return moduleName ? settings[moduleName] !== false : true;
}

/** Speichert eine Verwarnung über die abgesicherte Dashboard-API. */
async function storeWarning({ guildId, userId, moderatorId, reason }) {
  if (!process.env.BOT_API_KEY) {
    console.warn("[API] BOT_API_KEY fehlt; Verwarnung wurde nicht gespeichert.");
    return false;
  }

  try {
    await axios.post(
      `${DASHBOARD_URL}/api/warnings`,
      { guildId, userId, moderatorId, reason },
      { headers: botHeaders() },
    );
    return true;
  } catch (error) {
    console.warn("[API] Konnte Verwarnung nicht speichern:", error.message);
    return false;
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99
  }
}

async function getWarnings(guildId, userId) {
<<<<<<< HEAD
  try {
    const res = await client.get(`/api/guilds/${guildId}/warnings`, {
      params: { user_id: userId },
    });
    return res.data;
  } catch (error) {
    console.error(`[API] Verwarnungen konnten nicht geladen werden (${guildId}/${userId}):`, error.message);
    throw error;
=======
  if (!process.env.BOT_API_KEY) return [];
  try {
    const res = await axios.get(`${DASHBOARD_URL}/api/warnings`, {
      headers: botHeaders(),
      params: { guildId, ...(userId ? { userId } : {}) },
    });
    return res.data.warnings || [];
  } catch (error) {
    console.warn("[API] Konnte Verwarnungen nicht abrufen:", error.message);
    return [];
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99
  }
}

module.exports = {
  getGuildSettings,
  isCommandEnabled,
<<<<<<< HEAD
  syncBotGuilds,
  storeWarning,
  getWarnings,
};
=======
  storeWarning,
  getWarnings,
};
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99
