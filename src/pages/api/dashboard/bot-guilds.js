import { readDashboardSession } from "../../../lib/server/auth.mjs";
import { filterBotGuildsForSession } from "../../../lib/server/bot-guilds.mjs";
import { getBotGuilds } from "../../../lib/server/db.mjs";

export const prerender = false;

export async function GET({ request }) {
  const session = await readDashboardSession(request);
  if (!session) return new Response("Bitte melde dich erneut an.", { status: 401 });

  const guildIds = filterBotGuildsForSession(session, await getBotGuilds());

  return Response.json(
    { guildIds },
    { headers: { "Cache-Control": "no-store" } },
  );
}
