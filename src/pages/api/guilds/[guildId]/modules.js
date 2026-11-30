import { getGuildSettings } from "../../../../lib/server/db.mjs";
import { botApiAuthorized } from "../../../../lib/server/bot-api.mjs";

export const prerender = false;

export async function GET({ request, params }) {
  if (!botApiAuthorized(request)) {
    return new Response("Nicht autorisiert.", { status: 401 });
  }
  if (!/^\d{17,20}$/.test(params.guildId)) {
    return new Response("Ungültige Server-ID.", { status: 400 });
  }

  return Response.json((await getGuildSettings(params.guildId)).modules);
}
