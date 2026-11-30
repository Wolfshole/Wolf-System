// bot/utils/modules.js
const axios = require('axios');

<<<<<<< HEAD
const DASHBOARD_URL = process.env.API_URL || process.env.DASHBOARD_URL || 'http://localhost:4321';

async function isModuleEnabled(guildId, moduleName) {
  try {
    const res = await axios.get(`${DASHBOARD_URL}/api/guilds/${guildId}/modules`, {
      headers: { 'x-api-key': process.env.BOT_API_KEY },
    });
    return res.data[moduleName] !== false;
  } catch (error) {
    console.error(`[API] Modulstatus konnte nicht geladen werden (${moduleName}):`, error.message);
    throw error;
=======
const DASHBOARD_URL = process.env.DASHBOARD_URL || 'http://localhost:4321';

async function isModuleEnabled(guildId, moduleName) {
  try {
    const res = await axios.get(`${DASHBOARD_URL}/api/modules`);
    const guildSettings = res.data.find(g => g.guildId === guildId);
    return guildSettings?.[moduleName] === true;
  } catch (e) {
    return false; // Standardmäßig deaktiviert bei Fehler
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99
  }
}

module.exports = { isModuleEnabled };