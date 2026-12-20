const { recordVoiceSupport } = require("../utils/api");

// Meldet dem Dashboard, wer sich gerade gemeinsam in einem Sprachkanal befindet.
// Ob der Kanal der Support-Kanal ist und wer zum Team gehört, entscheidet das Dashboard.
module.exports = {
  name: "voiceStateUpdate",

  async execute(oldState, newState) {
    const channel = newState.channel;
    if (!channel || newState.channelId === oldState.channelId || !channel.isVoiceBased()) return;

    const members = [...channel.members.values()].filter((member) => !member.user.bot);
    if (members.length < 2) return;

    await recordVoiceSupport({
      guildId: newState.guild.id,
      channelId: channel.id,
      members: members.slice(0, 50).map((member) => ({
        id: member.id,
        roles: [...member.roles.cache.keys()],
      })),
    });
  },
};
