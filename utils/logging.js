function truncate(value, limit = 3900) {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit - 3)}...`;
}

async function sendGuildLog(guild, channelId, { title, description, color = 0x8c73d6 }) {
  if (!channelId) return;

  try {
    const channel = await guild.channels.fetch(channelId);
    if (!channel?.isTextBased() || !channel.isSendable()) {
      console.warn(`[Logging] Kanal ${channelId} ist nicht beschreibbar.`);
      return;
    }

    await channel.send({
      embeds: [{
        color,
        title,
        description: truncate(description),
        timestamp: new Date().toISOString(),
      }],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error(`[Logging] Ereignis konnte in ${channelId} nicht protokolliert werden:`, error.message);
  }
}

module.exports = { sendGuildLog };
