import { timingSafeEqual } from "node:crypto";
import {
  recordBotHeartbeat,
  replaceBotGuilds,
} from "../../../../lib/server/db.mjs";
import { cleanBotVersion } from "../../../../lib/status.mjs";

export const prerender = false;

function authorized(request) {
  const expected = process.env.BOT_API_KEY;
  const supplied = request.headers.get("x-api-key");
  if (!expected || !supplied) return false;
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  if (expectedBuffer.length !== suppliedBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, suppliedBuffer);
}

export async function POST({ request }) {
  if (!process.env.BOT_API_KEY) {
    return new Response("BOT_API_KEY ist auf dem Dashboard-Server nicht gesetzt.", {
      status: 503,
    });
  }
  if (!authorized(request)) return new Response("Nicht autorisiert.", { status: 401 });

  const body = await request.json();
  if (
    !Array.isArray(body.guilds) ||
    body.guilds.some(
      (guild) =>
        !guild ||
        typeof guild.id !== "string" ||
        !/^\d{17,20}$/.test(guild.id) ||
        typeof guild.name !== "string",
    )
  ) {
    return new Response("Ungültige Serverliste.", { status: 400 });
  }

  await replaceBotGuilds(body.guilds);
  await recordBotHeartbeat(body.guilds.length, Date.now(), cleanBotVersion(body.version));
  return Response.json({ synced: body.guilds.length });
}
