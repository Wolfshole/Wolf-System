const axios = require("axios");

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
  }
}

async function getWarnings(guildId, userId) {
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
  }
}

module.exports = {
  getGuildSettings,
  isCommandEnabled,
  storeWarning,
  getWarnings,
};
