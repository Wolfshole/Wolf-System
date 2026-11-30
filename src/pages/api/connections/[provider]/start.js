import { connectionProviders, providerIsConfigured } from "../../../../lib/connections.mjs";
import {
  createDiscordAuthorizeUrl,
  createOpaqueToken,
  dashboardSessionHash,
  readDashboardSession,
  sha256,
  cookieHeader,
  STATE_COOKIE,
} from "../../../../lib/server/auth.mjs";
import { saveOAuthState } from "../../../../lib/server/db.mjs";

export const prerender = false;

export async function GET({ request, params }) {
  const config = connectionProviders[params.provider];
  if (!config) return new Response("Unbekannter Verbindungsanbieter.", { status: 404 });
  if (!await readDashboardSession(request)) {
    return new Response(null, { status: 303, headers: { Location: "/api/auth/login" } });
  }
  if (!providerIsConfigured(params.provider)) {
    return new Response(
      `${config.clientId}, ${config.clientSecret} und ${config.redirectUri} müssen für diese Verbindung in der .env gesetzt sein.`,
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }

  const state = createOpaqueToken();
  const stateHash = sha256(state);
  const sessionHash = dashboardSessionHash(request);
  await saveOAuthState(
    stateHash,
    `connection:${params.provider}`,
    null,
    sessionHash,
    Date.now() + 10 * 60 * 1000,
  );

  const url = new URL(config.authorizeUrl);
  const redirectUri = process.env[config.redirectUri];
  const parameters = {
    client_id: process.env[config.clientId],
    redirect_uri: redirectUri,
    response_type: "code",
    state,
    ...(params.provider === "youtube"
      ? {
          scope: "openid email profile https://www.googleapis.com/auth/youtube.readonly",
          access_type: "online",
          prompt: "select_account",
        }
      : { scope: "user:read:email" }),
  };
  url.search = new URLSearchParams(parameters).toString();

  return new Response(null, {
    status: 302,
    headers: {
      Location: url.toString(),
      "Set-Cookie": cookieHeader(STATE_COOKIE, state, 600),
      "Cache-Control": "no-store",
    },
  });
}
