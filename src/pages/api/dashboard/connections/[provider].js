import { readDashboardSession } from "../../../../lib/server/auth.mjs";
import {
  createUserNotification,
  deleteUserConnection,
  getUserPreferences,
} from "../../../../lib/server/db.mjs";
import { connectionProviders } from "../../../../lib/connections.mjs";

export const prerender = false;

export async function POST({ request, params, url }) {
  const session = await readDashboardSession(request);
  if (!session) return new Response("Bitte melde dich erneut an.", { status: 401 });
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) {
    return new Response("Ungültige Anfragequelle.", { status: 403 });
  }
  if (!connectionProviders[params.provider]) {
    return new Response("Unbekannter Verbindungsanbieter.", { status: 404 });
  }

  await deleteUserConnection(session.user.id, params.provider);
  const language = (await getUserPreferences(session.user.id)).language;
  const providerName = connectionProviders[params.provider].name;
  await createUserNotification(
    session.user.id,
    language === "en" ? "Connection removed" : "Verbindung getrennt",
    language === "en"
      ? `${providerName} was removed from your Wolf profile.`
      : `${providerName} wurde aus deinem Wolf-Profil entfernt.`,
  );
  return new Response(null, {
    status: 303,
    headers: { Location: "/dashboard/verbindungen", "Cache-Control": "no-store" },
  });
}
