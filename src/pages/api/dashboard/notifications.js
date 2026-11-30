import { markUserNotificationsRead } from "../../../lib/server/db.mjs";
import { readDashboardSession } from "../../../lib/server/auth.mjs";

export const prerender = false;

export async function POST({ request, url }) {
  const session = await readDashboardSession(request);
  if (!session) return new Response("Bitte melde dich erneut an.", { status: 401 });

  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) {
    return new Response("Ungültige Anfragequelle.", { status: 403 });
  }

  await markUserNotificationsRead(session.user.id);
  return new Response(null, {
    status: 303,
    headers: {
      Location: `/dashboard/benachrichtigungen`,
      "Cache-Control": "no-store",
    },
  });
}
