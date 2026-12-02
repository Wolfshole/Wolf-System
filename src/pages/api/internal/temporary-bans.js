import {
  getDueTemporaryBans,
  removeTemporaryBan,
  scheduleTemporaryBan,
} from "../../../lib/server/db.mjs";
import { botApiAuthorized } from "../../../lib/server/bot-api.mjs";

export const prerender = false;

const isDiscordId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);

export async function GET({ request }) {
  if (!botApiAuthorized(request)) {
    return new Response("Nicht autorisiert.", { status: 401 });
  }
  return Response.json(await getDueTemporaryBans());
}

export async function POST({ request }) {
  if (!botApiAuthorized(request)) {
    return new Response("Nicht autorisiert.", { status: 401 });
  }

  const body = await request.json();
  if (!body || !isDiscordId(body.guildId) || !isDiscordId(body.userId)) {
    return new Response("Ungültige Server- oder Nutzer-ID.", { status: 400 });
  }

  if (body.action === "schedule") {
    if (!Number.isSafeInteger(body.expiresAt) || body.expiresAt <= 0) {
      return new Response("Ungültiger Ablaufzeitpunkt.", { status: 400 });
    }
    await scheduleTemporaryBan(body.guildId, body.userId, body.expiresAt);
    return Response.json({ scheduled: true });
  }

  if (body.action === "remove") {
    await removeTemporaryBan(body.guildId, body.userId);
    return Response.json({ removed: true });
  }

  return new Response("Ungültige Aktion.", { status: 400 });
}
