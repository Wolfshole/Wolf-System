import { readDashboardSession } from "../../../lib/server/auth.mjs";
import { syncManageableGuilds } from "../../../lib/server/dashboard-guild-sync.mjs";

export const prerender = false;

export async function GET({ request }) {
  const session = await readDashboardSession(request);
  if (!session) return new Response("Bitte melde dich erneut an.", { status: 401 });

  try {
    const result = await syncManageableGuilds(session);
    if (result.requiresLogin) {
      return Response.json(
        { error: "Bitte melde dich erneut mit Discord an.", requiresLogin: true },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    return Response.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[Dashboard] Discord-Serverliste konnte nicht synchronisiert werden:", error);
    if (error.status === 400 || error.status === 401 || error.status === 403) {
      return Response.json(
        { error: "Bitte melde dich erneut mit Discord an.", requiresLogin: true },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    return new Response("Discord-Serverliste konnte nicht synchronisiert werden.", {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
