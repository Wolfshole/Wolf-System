const { SlashCommandBuilder } = require("discord.js");

module.exports = {
  data: new SlashCommandBuilder().setName("ping").setDescription("Zeigt die Bot-Latenz an"),
  async execute(interaction) {
    const sent = await interaction.reply({ content: "Pinging …", fetchReply: true });
    return interaction.editReply(`Pong! WebSocket: ${interaction.client.ws.ping} ms · Antwort: ${sent.createdTimestamp - interaction.createdTimestamp} ms`);
  },
};
