const BLACKLISTED_TARGET_ERROR =
  "Dieser Nutzer ist durch die Rollen-Blacklist vor Moderationsmaßnahmen geschützt.";

async function fetchGuildMemberForModeration(guild, userId) {
  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if (error.code === 10007) return null;
    throw error;
  }
}

function isModerationTargetBlacklisted(member, blacklistedRoleIds = []) {
  if (!member) return false;
  return blacklistedRoleIds.some((roleId) => member.roles.cache.has(roleId));
}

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

module.exports = {
  BLACKLISTED_TARGET_ERROR,
  fetchGuildMemberForModeration,
  isModerationTargetBlacklisted,
  moderationError,
};
