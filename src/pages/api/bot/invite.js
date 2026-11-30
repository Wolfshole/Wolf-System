import {
  createDiscordAuthorizeUrl,
  createOpaqueToken,
  dashboardSessionHash,
  getDiscordConfiguration,
  readDashboardSession,
  sha256,
  cookieHeader,
  STATE_COOKIE,
} from "../../../lib/server/auth.mjs";
import { hasBotJoinedGuild, saveOAuthState } from "../../../lib/server/db.mjs";

export const prerender = false;

const botPermissions = [
  1n << 1n,
  1n << 2n,
  1n << 10n,
  1n << 11n,
  1n << 13n,
  1n << 14n,
  1n << 16n,
  1n << 40n,
].reduce((permissions, permission) => permissions | permission, 0n).toString();

export async function GET({ request, url }) {
  const guildId = url.searchParams.get("guild_id");
  let sessionHash = null;

  if (guildId) {
    if (!/^\d{17,20}$/.test(guildId)) {
      return new Response("Ungültige Server-ID.", { status: 400 });
    }

    const session = await readDashboardSession(request);
    const guild = session?.guilds.find((entry) => entry.id === guildId);
    if (!guild) {
      return new Response("Du hast keine Verwaltungsberechtigung für diesen Server.", {
        status: 403,
      });
    }
    if (await hasBotJoinedGuild(guildId)) {
      return new Response(null, {
        status: 303,
        headers: { Location: `/dashboard/${guildId}/uebersicht` },
      });
    }
    sessionHash = dashboardSessionHash(request);
  }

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
  await saveOAuthState(
    sha256(state),
    "invite",
    guildId,
    sessionHash,
    Date.now() + 10 * 60 * 1000,
  );

  const location = createDiscordAuthorizeUrl({
    clientId,
    redirectUri,
    state,
    scope: "bot applications.commands",
    extra: {
      permissions: botPermissions,
      ...(guildId ? { guild_id: guildId, disable_guild_select: "true" } : {}),
    },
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
