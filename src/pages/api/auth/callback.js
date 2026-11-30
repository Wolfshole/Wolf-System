import {
  clearCookieHeader,
  cookieHeader,
  createOpaqueToken,
  encryptOAuthTokens,
  exchangeDiscordCode,
  fetchDiscordUser,
  fetchManageableGuilds,
  readCookie,
  safeStateMatches,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  sha256,
  STATE_COOKIE,
} from "../../../lib/server/auth.mjs";
import {
  consumeOAuthState,
  getSession,
  saveSession,
} from "../../../lib/server/db.mjs";

export const prerender = false;

function redirect(location, cookieHeaders = []) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const cookie of cookieHeaders) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

function errorResponse(message, status = 400) {
  return new Response(
    `<!doctype html><html lang="de"><meta charset="utf-8"><title>Anmeldung fehlgeschlagen</title><body style="font:16px system-ui;background:#0b0c12;color:#f5f4fb;padding:3rem"><h1>Anmeldung fehlgeschlagen</h1><p>${message}</p><p><a style="color:#b59cff" href="/">Zur Startseite</a></p></body></html>`,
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

export async function GET({ request, url }) {
  const stateCookie = readCookie(request, STATE_COOKIE);
  const stateQuery = url.searchParams.get("state");
  if (!safeStateMatches(stateCookie, stateQuery)) {
    return errorResponse("Der OAuth-Sicherheitswert stimmt nicht. Bitte starte den Vorgang erneut.");
  }

  const storedState = await consumeOAuthState(sha256(stateQuery));
  if (!storedState) {
    return errorResponse("Der Anmeldevorgang ist abgelaufen. Bitte starte ihn erneut.");
  }

  const code = url.searchParams.get("code");
  if (!code || url.searchParams.has("error")) {
    return errorResponse("Discord hat die Autorisierung abgebrochen oder keinen Code zurückgegeben.");
  }

  try {
    const token = await exchangeDiscordCode(code);

    if (storedState.kind === "invite") {
      const currentSession = storedState.session_hash
        ? await getSession(storedState.session_hash)
        : null;
      if (storedState.session_hash && !currentSession) {
        return errorResponse("Deine Dashboard-Sitzung ist abgelaufen. Melde dich erneut an.", 401);
      }

      return redirect("/dashboard?invite=pending", [
        clearCookieHeader(STATE_COOKIE),
      ]);
    }

    const user = await fetchDiscordUser(token.access_token);
    const guilds = await fetchManageableGuilds(token.access_token);
    const sessionToken = createOpaqueToken();
    const sessionHash = sha256(sessionToken);

    await saveSession(
      sessionHash,
      user,
      guilds,
      Date.now() + SESSION_TTL_MS,
      encryptOAuthTokens({
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        accessTokenExpiresAt: Date.now() + Number(token.expires_in) * 1000,
      }),
    );

    return redirect("/dashboard", [
      clearCookieHeader(STATE_COOKIE),
      cookieHeader(SESSION_COOKIE, sessionToken, SESSION_TTL_MS / 1000),
    ]);
  } catch (error) {
    console.error("[OAuth] Discord-Anmeldung fehlgeschlagen:", error);
    return errorResponse("Discord konnte die Anmeldung nicht abschließen. Prüfe die OAuth-Konfiguration und versuche es erneut.", 502);
  }
}
