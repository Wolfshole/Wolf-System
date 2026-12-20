import { botApiAuthorized } from "../../../../lib/server/bot-api.mjs";
import { refreshTeamRoster } from "../../../../lib/server/team-roster.mjs";

export const prerender = false;

// Der Bot meldet Rollen-, Namens- oder Mitgliedsänderungen; eine bereits gesendete Teamliste wird dann aktualisiert.
export async function POST({ request, params }) {
  if (!botApiAuthorized(request)) return new Response("Nicht autorisiert.", { status: 401 });
  if (!/^\d{17,20}$/.test(params.guildId || "")) return new Response("Ungültige Server-ID.", { status: 400 });
  const result = await refreshTeamRoster(params.guildId);
  return Response.json({ refreshed: result.skipped === false });
}
