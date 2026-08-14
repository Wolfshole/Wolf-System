function moderationError(interaction, targetMember) {
  if (!targetMember) return "Der Nutzer ist nicht auf diesem Server.";
  if (targetMember.id === interaction.user.id) return "Du kannst dich nicht selbst moderieren.";
  if (targetMember.id === interaction.guild.ownerId) return "Der Serverinhaber kann nicht moderiert werden.";

  const moderatorIsOwner = interaction.user.id === interaction.guild.ownerId;
  if (!moderatorIsOwner && interaction.member.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    return "Deine höchste Rolle muss über der Rolle des Nutzers stehen.";
  }

  const botMember = interaction.guild.members.me;
  if (!botMember || botMember.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    return "Meine höchste Rolle muss über der Rolle des Nutzers stehen.";
  }
  return null;
}

module.exports = { moderationError };
