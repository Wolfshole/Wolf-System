import { getBotGuilds } from "../../../lib/server/db.mjs";

export const prerender = false;

export async function GET() {
  const guilds = await getBotGuilds();
  return Response.json(
    { guilds: guilds.length },
    { headers: { "Cache-Control": "no-store" } },
  );
}
