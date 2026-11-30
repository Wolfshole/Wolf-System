// bot/utils/modules.js
const axios = require('axios');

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
  }
}

module.exports = { isModuleEnabled };