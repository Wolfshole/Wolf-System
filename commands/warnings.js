const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require("discord.js");
const { getModerationCommandAccess, getWarnings } = require("../utils/api");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("warnings")
    .setDescription("Zeigt die gespeicherten Verwarnungen eines Nutzers")
    .addUserOption((option) => option.setName("user").setDescription("Nutzer, dessen Verwarnungen angezeigt werden").setRequired(true))
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    const access = await getModerationCommandAccess(
      interaction,
      "warnings",
      PermissionFlagsBits.KickMembers,
    );
    if (!access.enabled) {
      return interaction.reply({ content: "Das Moderations-Modul ist auf diesem Server deaktiviert.", ephemeral: true });
    }
    if (!access.authorized) {
      return interaction.reply({ content: "Du hast keine Berechtigung für diesen Befehl.", ephemeral: true });
    }

    const user = interaction.options.getUser("user");
    const warnings = await getWarnings(interaction.guild.id, user.id);
    if (!warnings.length) {
      return interaction.reply({ content: `${user.tag} hat keine gespeicherten Verwarnungen.`, ephemeral: true });
    }

    const embed = new EmbedBuilder()
      .setTitle(`Letzte Verwarnungen: ${user.tag}`)
      .setColor("Orange")
      .setDescription(warnings.map((warning, index) => {
        const date = `<t:${Math.floor(new Date(warning.createdAt).getTime() / 1000)}:d>`;
        return `**${index + 1}.** ${warning.reason}\nModerator: <@${warning.moderatorId}> · ${date}`;
      }).join("\n\n"))
      .setTimestamp();

    return interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
