import {
  dashboardSessionHash,
  clearCookieHeader,
  readCookie,
  safeStateMatches,
  sha256,
  STATE_COOKIE,
} from "../../../../lib/server/auth.mjs";
import {
  consumeOAuthState,
  getSession,
  saveUserConnection,
} from "../../../../lib/server/db.mjs";
import {
  connectionProviders,
  providerIsConfigured,
} from "../../../../lib/connections.mjs";

export const prerender = false;

function fail(message, status = 400) {
  return new Response(
    `<!doctype html><html lang="de"><meta charset="utf-8"><title>Verbindung fehlgeschlagen</title><body style="font:16px system-ui;background:#0b0c12;color:#f5f4fb;padding:3rem"><h1>Verbindung fehlgeschlagen</h1><p>${message}</p><p><a style="color:#b59cff" href="/dashboard/verbindungen">Zurück zu Verbindungen</a></p></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Set-Cookie": clearCookieHeader(STATE_COOKIE),
      },
    },
  );
}

async function exchangeCode(provider, code) {
  const config = connectionProviders[provider];
  const form = new URLSearchParams({
    client_id: process.env[config.clientId],
    client_secret: process.env[config.clientSecret],
    code,
    grant_type: "authorization_code",
    redirect_uri: process.env[config.redirectUri],
  });
  const tokenUrl =
    provider === "youtube"
      ? "https://oauth2.googleapis.com/token"
      : "https://id.twitch.tv/oauth2/token";
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  if (!response.ok) {
    throw new Error(`OAuth-Token konnte nicht abgerufen werden (HTTP ${response.status}).`);
  }
  return response.json();
}

async function fetchProviderProfile(provider, accessToken) {
  if (provider === "youtube") {
    const response = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) {
      throw new Error(`YouTube-Kanal konnte nicht geladen werden (HTTP ${response.status}).`);
    }
    const data = await response.json();
    const channel = data.items?.[0];
    if (!channel) throw new Error("Im verbundenen Google-Konto wurde kein YouTube-Kanal gefunden.");
    return {
      externalId: channel.id,
      displayName: channel.snippet.title,
      avatarUrl:
        channel.snippet.thumbnails?.high?.url ||
        channel.snippet.thumbnails?.default?.url ||
        null,
    };
  }

  const response = await fetch("https://api.twitch.tv/helix/users", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Client-Id": process.env.TWITCH_CLIENT_ID,
    },
  });
  if (!response.ok) {
    throw new Error(`Twitch-Profil konnte nicht geladen werden (HTTP ${response.status}).`);
  }
  const data = await response.json();
  const profile = data.data?.[0];
  if (!profile) throw new Error("Twitch hat kein Profil für dieses Konto zurückgegeben.");
  return {
    externalId: profile.id,
    displayName: profile.display_name || profile.login,
    avatarUrl: profile.profile_image_url || null,
  };
}

export async function GET({ request, params, url }) {
  const provider = params.provider;
  if (!connectionProviders[provider]) return fail("Unbekannter Verbindungsanbieter.", 404);
  const cookieState = readCookie(request, STATE_COOKIE);
  const queryState = url.searchParams.get("state");
  if (!safeStateMatches(cookieState, queryState)) {
    return fail("Der OAuth-Sicherheitswert stimmt nicht. Bitte starte erneut.");
  }
  const state = await consumeOAuthState(sha256(queryState));
  if (!state || state.kind !== `connection:${provider}`) {
    return fail("Der Verbindungsvorgang ist abgelaufen. Bitte starte erneut.");
  }
  if (url.searchParams.has("error")) {
    return fail("Der Anbieter hat die Verbindung abgelehnt.");
  }
  if (!providerIsConfigured(provider)) {
    return fail("Die OAuth-Zugangsdaten für diesen Anbieter fehlen.", 503);
  }
  const session = state.session_hash ? await getSession(state.session_hash) : null;
  if (!session || dashboardSessionHash(request) !== state.session_hash) {
    return fail("Deine Dashboard-Sitzung ist abgelaufen oder hat sich geändert. Melde dich erneut an.", 401);
  }

  const code = url.searchParams.get("code");
  if (!code) return fail("Der Anbieter hat keinen Autorisierungscode zurückgegeben.");

  try {
    const token = await exchangeCode(provider, code);
    const connection = await fetchProviderProfile(provider, token.access_token);
    await saveUserConnection(session.user.id, provider, connection);
    return new Response(null, {
      status: 303,
      headers: {
        Location: "/dashboard/verbindungen?saved=1",
        "Set-Cookie": clearCookieHeader(STATE_COOKIE),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error(`[Connections] ${provider} OAuth fehlgeschlagen:`, error.message);
    return fail("Das Profil konnte nicht verbunden werden. Prüfe die Zugangsdaten und Berechtigungen.", 502);
  }
}
