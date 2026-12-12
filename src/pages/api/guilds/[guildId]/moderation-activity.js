import { botApiAuthorized } from "../../../../lib/server/bot-api.mjs";
import { recordModerationActivity } from "../../../../lib/server/db.mjs";

export const prerender = false;

const isDiscordId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);

export async function POST({ request, params }) {
  if (!botApiAuthorized(request)) {
    return new Response("Nicht autorisiert.", { status: 401 });
  }
  if (!isDiscordId(params.guildId)) {
    return new Response("Ungültige Server-ID.", { status: 400 });
  }

  const body = await request.json().catch(() => null);
  if (
    !body ||
    !isDiscordId(body.moderatorId) ||
    (body.targetId !== null && body.targetId !== undefined && !isDiscordId(body.targetId)) ||
    typeof body.action !== "string" ||
    !/^[a-z_]{2,32}$/.test(body.action) ||
    typeof body.reason !== "string" ||
    body.reason.length > 1000
  ) {
    return new Response("Ungültige Moderationsaktivität.", { status: 400 });
  }

  await recordModerationActivity({
    guildId: params.guildId,
    moderatorId: body.moderatorId,
    targetId: body.targetId || null,
    action: body.action,
    reason: body.reason,
  });
  return Response.json({ stored: true }, { status: 201 });
}
