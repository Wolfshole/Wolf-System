const { handleTicketButton } = require("../utils/tickets");

module.exports = {
  name: "interactionCreate",
  once: false,

  async execute(interaction) {
    if (
      interaction.isButton() &&
      (interaction.customId === "wolf-ticket:create" ||
        interaction.customId.startsWith("wolf-ticket:create:") ||
        interaction.customId === "wolf-ticket:close")
    ) {
      try {
        await handleTicketButton(interaction);
      } catch (error) {
        console.error("[Ticket] Ticket-Interaktion fehlgeschlagen:", error);
        const errorReply = {
          content: "Das Ticket konnte nicht verarbeitet werden. Bitte prüfe die Bot-Berechtigungen oder wende dich an den Serveradmin.",
          ephemeral: true,
        };
        if (interaction.deferred) {
          await interaction.editReply({ content: errorReply.content });
        } else if (interaction.replied) {
          await interaction.followUp(errorReply);
        } else {
          await interaction.reply(errorReply);
        }
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;

    const command = interaction.client.commands.get(interaction.commandName);

    if (!command) {
      console.warn(`[WARN] Command ${interaction.commandName} nicht gefunden.`);
      return;
    }

    try {
      await command.execute(interaction);
    } catch (error) {
      console.error(
        `[ERROR] Fehler beim Command ${interaction.commandName}:`,
        error,
      );

      const errorReply = {
        content: "❌ Es gab einen Fehler beim Ausführen dieses Commands!",
        ephemeral: true,
      };

      if (interaction.deferred) {
        await interaction.editReply({ content: errorReply.content });
      } else if (interaction.replied) {
        await interaction.followUp(errorReply);
      } else {
        await interaction.reply(errorReply);
      }
    }
  },
};
