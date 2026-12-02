const {Events, ActivityType} = require('discord.js');
const {
    getDueTemporaryBans,
    removeTemporaryBan,
    syncBotGuilds,
} = require("../utils/api");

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

        let processingTemporaryBans = false;
        const processTemporaryBans = async () => {
            if (processingTemporaryBans) return;
            processingTemporaryBans = true;
            try {
                const dueBans = await getDueTemporaryBans();
                for (const ban of dueBans) {
                    try {
                        const guild = client.guilds.cache.get(ban.guildId) ||
                            await client.guilds.fetch(ban.guildId);
                        try {
                            await guild.members.unban(ban.userId, "Temporärer Warnungs-Bann abgelaufen");
                        } catch (error) {
                            if (error.code !== 10026) throw error;
                        }
                        await removeTemporaryBan(ban.guildId, ban.userId);
                        console.log(`[Moderation] Temporärer Bann von ${ban.userId} auf ${ban.guildId} ist abgelaufen.`);
                    } catch (error) {
                        console.error(
                            `[Moderation] Temporärer Bann für ${ban.userId} auf ${ban.guildId} konnte nicht aufgehoben werden:`,
                            error,
                        );
                    }
                }
            } catch (error) {
                console.error("[Moderation] Abgelaufene temporäre Banns konnten nicht verarbeitet werden:", error);
            } finally {
                processingTemporaryBans = false;
            }
        };

        const temporaryBanInterval = setInterval(() => {
            void processTemporaryBans();
        }, 60_000);
        temporaryBanInterval.unref();
        await processTemporaryBans();
    }
};
