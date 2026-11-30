const {Events, ActivityType} = require('discord.js');
<<<<<<< HEAD
const { syncBotGuilds } = require("../utils/api");
=======
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99

module.exports = {
    name: Events.ClientReady,
    once: true,
<<<<<<< HEAD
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
=======
    execute(client) {
        console.log(`Bot ist bereit! Eingeloggt als ${client.user.tag}`);
        client.user.setActivity('Gamet Studios', { type: ActivityType.Watching });
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99
    }
};
