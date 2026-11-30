const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

module.exports = {
  data: new SlashCommandBuilder().setName("help").setDescription("Zeigt alle verfügbaren Commands"),
  async execute(interaction) {
    const names = [...interaction.client.commands.keys()].sort().map((name) => `\`/${name}\``).join(", ");
    const embed = new EmbedBuilder()
      .setColor("Blurple")
      .setTitle("Gamet Studios Bot – Hilfe")
      .setDescription(`Verfügbare Commands:\n${names}`)
      .setFooter({ text: "Einige Moderations-Commands benötigen passende Berechtigungen." });
    return interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
