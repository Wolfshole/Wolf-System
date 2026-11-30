const {Events, ActivityType} = require('discord.js');
const { syncBotGuilds } = require("../utils/api");

module.exports = {
    name: Events.ClientReady,
    once: true,
    async execute(client) {
        console.log(`Bot ist bereit! Eingeloggt als ${client.user.tag}`);
        client.user.setActivity('Gamet Studios', { type: ActivityType.Watching });

        const syncGuilds = async (quiet = false) => {
            try {
                await syncBotGuilds(client, { quiet });
            } catch (error) {
                console.error("[Bot] Dashboard-Synchronisierung fehlgeschlagen:", error.message);
            }
        };

        const syncInterval = setInterval(() => syncGuilds(true), 30_000);
        syncInterval.unref();
        await syncGuilds();
    }
};
