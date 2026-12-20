const { requestTeamRosterRefresh } = require("../utils/api");

// Rollen- oder Namensänderungen können die Teamliste verändern; das Dashboard aktualisiert sie dann.
module.exports = {
  name: "guildMemberUpdate",

  async execute(oldMember, newMember) {
    const rolesChanged = oldMember.partial ||
      oldMember.roles.cache.size !== newMember.roles.cache.size ||
      [...newMember.roles.cache.keys()].some((roleId) => !oldMember.roles.cache.has(roleId));
    const nameChanged = !oldMember.partial && oldMember.nickname !== newMember.nickname;
    if (!rolesChanged && !nameChanged) return;
    requestTeamRosterRefresh(newMember.guild.id);
  },
};
