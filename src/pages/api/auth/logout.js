import {
  clearCookieHeader,
  dashboardSessionHash,
  SESSION_COOKIE,
} from "../../../lib/server/auth.mjs";
import { deleteSession } from "../../../lib/server/db.mjs";

export const prerender = false;

export async function POST({ request }) {
  const sessionHash = dashboardSessionHash(request);
  if (sessionHash) await deleteSession(sessionHash);

  return new Response(null, {
    status: 303,
    headers: {
      Location: "/",
      "Set-Cookie": clearCookieHeader(SESSION_COOKIE),
      "Cache-Control": "no-store",
    },
  });
}
