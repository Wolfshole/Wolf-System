import { getWarnings, storeWarning } from "../../../../lib/server/db.mjs";
import { botApiAuthorized } from "../../../../lib/server/bot-api.mjs";

export const prerender = false;

const isDiscordId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);

export async function GET({ request, params, url }) {
  if (!botApiAuthorized(request)) {
    return new Response("Nicht autorisiert.", { status: 401 });
  }
  const userId = url.searchParams.get("user_id");
  if (!isDiscordId(params.guildId) || !isDiscordId(userId)) {
    return new Response("Ungültige Server- oder Nutzer-ID.", { status: 400 });
  }

  return Response.json(await getWarnings(params.guildId, userId));
}

export async function POST({ request, params }) {
  if (!botApiAuthorized(request)) {
    return new Response("Nicht autorisiert.", { status: 401 });
  }
  if (!isDiscordId(params.guildId)) {
    return new Response("Ungültige Server-ID.", { status: 400 });
  }

  const body = await request.json();
  if (
    !isDiscordId(body.userId) ||
    !isDiscordId(body.moderatorId) ||
    typeof body.reason !== "string" ||
    body.reason.trim().length < 1 ||
    body.reason.length > 500
  ) {
    return new Response("Ungültige Verwarnungsdaten.", { status: 400 });
  }

  const result = await storeWarning({
    guildId: params.guildId,
    userId: body.userId,
    moderatorId: body.moderatorId,
    reason: body.reason.trim(),
  });
  return Response.json({ stored: true, ...result }, { status: 201 });
}
