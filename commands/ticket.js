const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { getGuildSettings } = require("../utils/api");

const ticketTopicPattern = /^wolf-ticket:open:(\d{17,20}):(\d{17,20})(?::(\d{17,20}|0))?(?::([a-zA-Z0-9-]{1,64}|0))?$/;

async function getTicketContext(interaction) {
  const match = interaction.channel?.topic?.match(ticketTopicPattern);
  if (!match) return null;
  const [, , supportRoleId, , panelId] = match;
  if (!panelId || panelId === "0") return null;
  const isSupport = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
    interaction.member?.roles?.cache?.has(supportRoleId);
  if (!isSupport) return null;
  const settings = await getGuildSettings(interaction.guildId);
  const panel = settings.tickets.panels?.find((item) => item.panel_id === panelId);
  let panelSettings = {};
  try { panelSettings = panel?.settings || JSON.parse(panel?.settings_json || "{}"); } catch { panelSettings = {}; }
  return { snippets: Array.isArray(panelSettings.snippets) ? panelSettings.snippets : [] };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Ticket-Helfer")
    .addSubcommand((subcommand) => subcommand
      .setName("textbaustein")
      .setDescription("Sendet einen vorbereiteten Textbaustein im Ticket")
      .addStringOption((option) => option
        .setName("name")
        .setDescription("Textbaustein auswählen")
        .setRequired(true)
        .setAutocomplete(true))),

  async execute(interaction) {
    const context = await getTicketContext(interaction);
    if (interaction.isAutocomplete()) {
      const query = interaction.options.getFocused().toLocaleLowerCase("de");
      const choices = (context?.snippets || [])
        .filter((snippet) => snippet.name.toLocaleLowerCase("de").includes(query))
        .slice(0, 25)
        .map((snippet) => ({ name: snippet.name.slice(0, 100), value: snippet.id }));
      await interaction.respond(choices);
      return;
    }
    if (!context) {
      await interaction.reply({ content: "Der Befehl funktioniert nur für das Support-Team in einem offenen Ticket.", ephemeral: true });
      return;
    }
    const snippetId = interaction.options.getString("name", true);
    const snippet = context.snippets.find((item) => item.id === snippetId);
    if (!snippet) {
      await interaction.reply({ content: "Dieser Textbaustein wurde nicht gefunden. Bitte aktualisiere die Auswahl.", ephemeral: true });
      return;
    }
    await interaction.reply({ content: snippet.content, allowedMentions: { parse: [] } });
  },
};
