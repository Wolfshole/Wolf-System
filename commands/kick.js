const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { isCommandEnabled } = require("../utils/api");
const { moderationError } = require("../utils/moderation");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("kick")
    .setDescription("Entfernt einen Nutzer vom Server")
    .addUserOption((option) => option.setName("user").setDescription("Zu entfernender Nutzer").setRequired(true))
    .addStringOption((option) => option.setName("grund").setDescription("Grund für den Kick"))
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),

  async execute(interaction) {
    if (!await isCommandEnabled(interaction.guild.id, "kick")) {
      return interaction.reply({ content: "Das Moderations-Modul ist deaktiviert.", ephemeral: true });
    }
    const user = interaction.options.getUser("user");
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    const error = moderationError(interaction, member);
    if (error) return interaction.reply({ content: error, ephemeral: true });

    const reason = interaction.options.getString("grund") || "Kein Grund angegeben";
    await member.kick(`${reason} | Moderator: ${interaction.user.tag}`);
    return interaction.reply({ content: `${user.tag} wurde entfernt. Grund: ${reason}`, ephemeral: true });
  },
};
