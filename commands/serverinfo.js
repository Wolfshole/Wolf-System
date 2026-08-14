const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

module.exports = {
  data: new SlashCommandBuilder().setName("serverinfo").setDescription("Zeigt Informationen über den Server"),
  async execute(interaction) {
    const { guild } = interaction;
    const owner = await guild.fetchOwner().catch(() => null);
    const embed = new EmbedBuilder()
      .setColor("Blurple")
      .setTitle(guild.name)
      .setThumbnail(guild.iconURL({ size: 256 }))
      .addFields(
        { name: "Server-ID", value: guild.id, inline: true },
        { name: "Mitglieder", value: String(guild.memberCount), inline: true },
        { name: "Erstellt", value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true },
        { name: "Inhaber", value: owner ? owner.user.tag : "Unbekannt", inline: true },
      );
    return interaction.reply({ embeds: [embed] });
  },
};
