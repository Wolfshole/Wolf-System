require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const { REST, Routes } = require("discord.js");

async function deployCommands() {
  const token = process.env.TOKEN;
  const clientId = process.env.DISCORD_CLIENT_ID;
  const devMode = process.env.DEV_MODE === "true";
  const devGuildId = process.env.DEV_GUILD_ID;

  if (!token || !clientId) {
    throw new Error("TOKEN und DISCORD_CLIENT_ID müssen in der .env gesetzt sein.");
  }
  if (devMode && !devGuildId) {
    throw new Error("DEV_GUILD_ID muss gesetzt sein, wenn DEV_MODE=true ist.");
  }

  const commandsPath = path.join(__dirname, "commands");
  const commandFiles = fs
    .readdirSync(commandsPath)
    .filter((file) => file.endsWith(".js"));
  const commands = [];

  for (const file of commandFiles) {
    const command = require(path.join(commandsPath, file));
    if (!command.data || typeof command.execute !== "function") {
      throw new Error(`Command ${file} benötigt data und execute.`);
    }
    commands.push(command.data.toJSON());
  }

  const route = devMode
    ? Routes.applicationGuildCommands(clientId, devGuildId)
    : Routes.applicationCommands(clientId);
  const rest = new REST({ version: "10" }).setToken(token);
  await rest.put(route, { body: commands });
  console.log(
    `${commands.length} Slash-Commands ${devMode ? `für Server ${devGuildId}` : "global"} registriert.`,
  );
}

deployCommands().catch((error) => {
  console.error("[Deploy] Slash-Commands konnten nicht registriert werden:", error.message);
  process.exitCode = 1;
});
