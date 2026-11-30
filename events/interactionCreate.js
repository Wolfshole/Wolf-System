<<<<<<< HEAD
const { handleTicketButton } = require("../utils/tickets");

=======
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99
module.exports = {
  name: "interactionCreate",
  once: false,

  async execute(interaction) {
<<<<<<< HEAD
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
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(errorReply);
        } else {
          await interaction.reply(errorReply);
        }
      }
      return;
    }

=======
    // Nur Slash Commands verarbeiten
>>>>>>> 457eaa559ec17fa5f880b3cad844e98a93582e99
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

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(errorReply);
      } else {
        await interaction.reply(errorReply);
      }
    }
  },
};
