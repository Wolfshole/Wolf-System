const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("userinfo")
    .setDescription("Zeigt Informationen über einen Nutzer")
    .addUserOption((option) => option.setName("user").setDescription("Nutzer, standardmäßig du selbst")),
  async execute(interaction) {
    const user = interaction.options.getUser("user") || interaction.user;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    const embed = new EmbedBuilder()
      .setColor("Blurple")
      .setAuthor({ name: user.tag, iconURL: user.displayAvatarURL() })
      .setThumbnail(user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: "Nutzer-ID", value: user.id, inline: true },
        { name: "Account erstellt", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`, inline: true },
        { name: "Server beigetreten", value: member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : "Nicht auf dem Server", inline: true },
      );
    return interaction.reply({ embeds: [embed] });
  },
};
