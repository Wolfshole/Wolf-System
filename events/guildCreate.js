const { syncBotGuilds } = require("../utils/api");

// Discord-User-ID, die bei jedem neuen Serverbeitritt eine DM erhält.
// Leer lassen, um die Benachrichtigung zu deaktivieren.
const NOTIFY_USER_ID = process.env.NOTIFY_USER_ID;

async function notifyJoin(guild) {
  if (!NOTIFY_USER_ID) return;
  try {
    const owner = await guild.fetchOwner().catch(() => null);
    const user = await guild.client.users.fetch(NOTIFY_USER_ID);
    await user.send(
      [
        `Der Bot wurde zu einem neuen Server hinzugefügt.`,
        ``,
        `Server: ${guild.name}`,
        `Server-ID: ${guild.id}`,
        `Mitglieder: ${guild.memberCount}`,
        `Inhaber: ${owner ? `${owner.user.tag} (${owner.id})` : "unbekannt"}`,
      ].join("\n"),
    );
  } catch (error) {
    // DMs können blockiert sein oder der Nutzer ist nicht erreichbar – nur loggen.
    console.error(`[Bot] Beitritts-DM für ${guild.id} konnte nicht gesendet werden:`, error.message);
  }
}

module.exports = {
  name: "guildCreate",
  async execute(guild) {
    try {
      await syncBotGuilds(guild.client);
    } catch (error) {
      console.error(`[Bot] Serverbeitritt ${guild.id} konnte nicht synchronisiert werden:`, error.message);
    }
    await notifyJoin(guild);
  },
};
