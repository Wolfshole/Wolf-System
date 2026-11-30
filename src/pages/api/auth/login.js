import { createOpaqueToken, createDiscordAuthorizeUrl, getDiscordConfiguration, sha256, cookieHeader, STATE_COOKIE } from "../../../lib/server/auth.mjs";
import { saveOAuthState } from "../../../lib/server/db.mjs";

export const prerender = false;

export async function GET() {
  let clientId;
  let redirectUri;
  try {
    ({ clientId, redirectUri } = getDiscordConfiguration());
  } catch (error) {
    return new Response(error.message, {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  const state = createOpaqueToken();
  await saveOAuthState(sha256(state), "login", null, null, Date.now() + 10 * 60 * 1000);
  const location = createDiscordAuthorizeUrl({
    clientId,
    redirectUri,
    state,
    scope: "identify guilds",
  });

  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Set-Cookie": cookieHeader(STATE_COOKIE, state, 600),
      "Cache-Control": "no-store",
    },
  });
}
